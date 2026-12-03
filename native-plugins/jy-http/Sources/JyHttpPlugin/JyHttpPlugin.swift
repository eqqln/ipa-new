import Foundation
import Capacitor
import Network

/// 极跃原生 HTTP 插件
/// - HTTP 明文：走原始 TCP socket（Network.framework），彻底绕过 iOS ATS。
///   重签工具（爱思/全能签）常重写 Info.plist 丢失 NSAllowsArbitraryLoads 例外，
///   此时 URLSession 会报 -1022 "App Transport Security requires a secure connection"。
///   裸 socket 不受 ATS 约束，无论重签怎么改 plist 都能直连 http://IP:端口 的宝塔面板。
/// - HTTPS：走 URLSession，delegate 信任自签证书，不自动跟随重定向。
@objc(JyHttpPlugin)
public class JyHttpPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "JyHttpPlugin"
    public let jsName = "JyHttp"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "request", returnType: CAPPluginReturnPromise)
    ]

    @objc public func request(_ call: CAPPluginCall) {
        guard let urlString = call.getString("url"), let url = URL(string: urlString) else {
            call.reject("JyHttp: 缺少或无效的 url")
            return
        }
        let method = (call.getString("method") ?? "GET").uppercased()
        let timeout = call.getDouble("timeout") ?? 20.0

        // headers
        var headers: [String: String] = [:]
        if let hs = call.getObject("headers") {
            for (k, v) in hs {
                if let s = v as? String { headers[k] = s }
                else if let n = v as? NSNumber { headers[k] = n.stringValue }
                else { headers[k] = "\(v)" }
            }
        }
        if headers["User-Agent"] == nil {
            headers["User-Agent"] = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1 BtSslRenew/2.9.8"
        }

        // body
        var body = Data()
        if let s = call.getString("data") {
            body = s.data(using: .utf8) ?? Data()
        } else if let o = call.getObject("data"), let d = try? JSONSerialization.data(withJSONObject: o, options: []) {
            body = d
            if headers["Content-Type"] == nil { headers["Content-Type"] = "application/json" }
        }

        let scheme = (url.scheme ?? "").lowercased()

        if scheme == "http" {
            // 裸 TCP socket：ATS 不适用，直连明文面板
            let host = url.host ?? ""
            let port = UInt16(url.port ?? 80)
            let raw = RawHTTPRequest(host: host, port: port, method: method,
                                     path: rawPath(url), headers: headers, body: body, timeout: timeout) {
                status, respHeaders, text, err in
                if let e = err {
                    call.reject("JyHttp 请求失败: \(e.localizedDescription)")
                    return
                }
                call.resolve([
                    "status": status,
                    "headers": respHeaders,
                    "data": text,
                    "url": urlString
                ])
            }
            raw.start()
            return
        }

        // https：URLSession + 信任自签证书
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.timeoutInterval = timeout
        request.cachePolicy = .reloadIgnoringLocalAndRemoteCacheData
        for (k, v) in headers { request.setValue(v, forHTTPHeaderField: k) }
        request.httpBody = body

        let cfg = URLSessionConfiguration.default
        cfg.timeoutIntervalForRequest = timeout
        cfg.timeoutIntervalForResource = timeout
        cfg.urlCache = nil
        let session = URLSession(configuration: cfg, delegate: self, delegateQueue: nil)
        let task = session.dataTask(with: request) { data, response, error in
            if let err = error {
                call.reject("JyHttp 请求失败: \(err.localizedDescription)")
                return
            }
            let http = response as? HTTPURLResponse
            let status = http?.statusCode ?? 0
            var hs: [String: String] = [:]
            if let all = http?.allHeaderFields {
                for (k, v) in all { hs["\(k)"] = "\(v)" }
            }
            let text = data.map { String(data: $0, encoding: .utf8) ?? String(decoding: $0, as: UTF8.self) } ?? ""
            call.resolve([
                "status": status,
                "headers": hs,
                "data": text,
                "url": response?.url?.absoluteString ?? urlString
            ])
        }
        task.resume()
    }
}

private func rawPath(_ url: URL) -> String {
    var p = url.path
    if p.isEmpty { p = "/" }
    if let q = url.query { p += "?" + q }
    return p
}

/// 原始 TCP HTTP/1.1 客户端（不受 ATS 约束）
private final class RawHTTPRequest {
    private let connection: NWConnection
    private let requestData: Data
    private let timeout: TimeInterval
    private var buffer = Data()
    private var status = 0
    private var headers: [String: String] = [:]
    private var completion: (Int, [String: String], String, Error?) -> Void
    private var didFinish = false
    private var selfRetain: RawHTTPRequest?

    init(host: String, port: UInt16, method: String, path: String,
         headers: [String: String], body: Data, timeout: TimeInterval,
         completion: @escaping (Int, [String: String], String, Error?) -> Void) {
        let p = NWEndpoint.Port(rawValue: port) ?? NWEndpoint.Port(rawValue: 80)!
        self.connection = NWConnection(host: NWEndpoint.Host(host), port: p, using: .tcp)
        self.timeout = timeout
        self.completion = completion

        var hs = headers
        hs["Host"] = "\(host):\(port)"
        hs["Connection"] = "close"
        hs["Content-Length"] = "\(body.count)"
        var req = "\(method) \(path) HTTP/1.1\r\n"
        for (k, v) in hs { req += "\(k): \(v)\r\n" }
        req += "\r\n"
        self.requestData = (req.data(using: .utf8) ?? Data()) + body
    }

    func start() {
        selfRetain = self
        DispatchQueue.global().asyncAfter(deadline: .now() + timeout) { [weak self] in
            guard let self = self, !self.didFinish else { return }
            self.finish(0, [:], "", NSError(domain: "JyHttp", code: -1001,
                userInfo: [NSLocalizedDescriptionKey: "请求超时"]))
        }
        connection.stateUpdateHandler = { [weak self] state in
            guard let self = self else { return }
            switch state {
            case .ready:
                self.connection.send(content: self.requestData, completion: .contentProcessed { _ in
                    self.receive()
                })
            case .failed(let err):
                self.finish(0, [:], "", err)
            default:
                break
            }
        }
        connection.start(queue: .global(qos: .userInitiated))
    }

    private func receive() {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [weak self] data, _, isComplete, error in
            guard let self = self, !self.didFinish else { return }
            if let d = data, !d.isEmpty { self.buffer.append(d) }
            if let e = error { self.finish(0, [:], "", e); return }
            if self.tryParse() {
                self.finish(self.status, self.headers, self.bodyText(), nil)
                return
            }
            if isComplete {
                self.finish(self.status, self.headers, self.bodyText(), nil)
                return
            }
            self.receive()
        }
    }

    /// 判断 body 是否已收全
    private func tryParse() -> Bool {
        guard let sep = findPattern([13, 10, 13, 10]) else { return false }
        let head = buffer.subdata(in: 0..<sep)
        let lines = String(data: head, encoding: .utf8)?
            .split(separator: "\r\n", omittingEmptySubsequences: false) ?? []
        if let first = lines.first {
            let parts = first.split(separator: " ", omittingEmptySubsequences: true)
            if parts.count >= 2 { status = Int(parts[1]) ?? 0 }
        }
        var contentLength: Int?
        var chunked = false
        for line in lines.dropFirst() {
            guard let colon = line.firstIndex(of: ":") else { continue }
            let k = String(line[..<colon]).trimmingCharacters(in: .whitespaces)
            let v = String(line[line.index(after: colon)...]).trimmingCharacters(in: .whitespaces)
            headers[k] = v
            let lk = k.lowercased()
            if lk == "content-length" { contentLength = Int(v) }
            if lk == "transfer-encoding", v.lowercased().contains("chunked") { chunked = true }
        }
        let bodyData = buffer.subdata(in: (sep + 4)..<buffer.count)
        if chunked { return decodeChunked(bodyData) != nil }
        if let len = contentLength { return bodyData.count >= len }
        return false
    }

    private func bodyText() -> String {
        guard let sep = findPattern([13, 10, 13, 10]) else { return "" }
        var body = buffer.subdata(in: (sep + 4)..<buffer.count)
        let isChunked = headers.first(where: { $0.key.lowercased() == "transfer-encoding" })?
            .value.lowercased().contains("chunked") ?? false
        if isChunked, let decoded = decodeChunked(body) { body = decoded }
        return String(data: body, encoding: .utf8) ?? String(decoding: body, as: UTF8.self)
    }

    private func decodeChunked(_ data: Data) -> Data? {
        var out = Data()
        var off = 0
        while off < data.count {
            guard let e = findCRLF(data, off) else { return nil }
            let line = String(data: data.subdata(in: off..<e), encoding: .utf8) ?? ""
            let size = Int(line.split(separator: ";").first ?? "", radix: 16) ?? 0
            off = e + 2
            if size == 0 { return out }
            guard off + size <= data.count else { return nil }
            out.append(data.subdata(in: off..<(off + size)))
            off += size
            if off + 1 < data.count, data[off] == 13, data[off + 1] == 10 { off += 2 }
        }
        return nil
    }

    private func findCRLF(_ d: Data, _ from: Int) -> Int? {
        var i = from
        while i + 1 < d.count {
            if d[i] == 13 && d[i + 1] == 10 { return i }
            i += 1
        }
        return nil
    }

    private func findPattern(_ pat: [UInt8]) -> Int? {
        let bytes = [UInt8](buffer)
        guard pat.count > 0, bytes.count >= pat.count else { return nil }
        var i = 0
        while i + pat.count <= bytes.count {
            if Array(bytes[i..<(i + pat.count)]) == pat { return i }
            i += 1
        }
        return nil
    }

    private func finish(_ status: Int, _ headers: [String: String], _ text: String, _ err: Error?) {
        guard !didFinish else { return }
        didFinish = true
        connection.cancel()
        let cb = completion
        cb(status, headers, text, err)
        completion = { _, _, _, _ in }
        selfRetain = nil
    }
}

// URLSession delegate：https 信任自签证书 + 不自动跟随重定向
extension JyHttpPlugin: URLSessionDelegate, URLSessionTaskDelegate {
    public func urlSession(_ session: URLSession,
                           didReceive challenge: URLAuthenticationChallenge,
                           completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
        if challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust,
           let trust = challenge.protectionSpace.serverTrust {
            completionHandler(.useCredential, URLCredential(trust: trust))
            return
        }
        completionHandler(.performDefaultHandling, nil)
    }

    public func urlSession(_ session: URLSession, task: URLSessionTask,
                           willPerformHTTPRedirection response: HTTPURLResponse,
                           newRequest request: URLRequest,
                           completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}
