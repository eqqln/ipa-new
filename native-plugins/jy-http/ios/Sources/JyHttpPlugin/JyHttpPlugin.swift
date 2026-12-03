import Foundation
import Capacitor

/// 极跃原生 HTTP 插件
/// 用 URLSession 直连任意宝塔面板，绕过 WKWebView 的 CORS 限制。
/// 支持自签名 HTTPS 证书（宝塔面板默认自签），支持 GET/POST/HEAD/PUT/DELETE。
@objc(JyHttpPlugin)
public class JyHttpPlugin: CAPPlugin, CAPBridgedPlugin {
    // Capacitor 8 要求插件遵循 CAPBridgedPlugin 并被 capacitor.config 的 packageClassList 声明，
    // 否则 JS 侧 registerPlugin('JyHttp') 会报 "plugin is not implemented on ios"。
    public let identifier = "JyHttpPlugin"
    public let jsName = "JyHttp"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "request", returnType: CAPPluginReturnPromise)
    ]

    /// JS 调用：Capacitor.Plugins.JyHttp.request({method,url,headers,data,responseType,timeout,redirect})
    @objc public func request(_ call: CAPPluginCall) {
        guard let urlString = call.getString("url"), let url = URL(string: urlString) else {
            call.reject("JyHttp: 缺少或无效的 url")
            return
        }
        let method = (call.getString("method") ?? "GET").uppercased()
        let timeout = call.getDouble("timeout") ?? 20.0

        var request = URLRequest(url: url)
        request.httpMethod = method
        request.timeoutInterval = timeout
        request.cachePolicy = .reloadIgnoringLocalAndRemoteCacheData

        // headers：JS 传来的字典
        if let headers = call.getObject("headers") {
            for (k, v) in headers {
                let value: String
                if let s = v as? String { value = s }
                else if let n = v as? NSNumber { value = n.stringValue }
                else { value = "\(v)" }
                request.setValue(value, forHTTPHeaderField: k)
            }
        }
        // 默认 iPhone UA，避免宝塔面板对非浏览器 UA 返回 404（安全入口场景已实测）
        if request.value(forHTTPHeaderField: "User-Agent") == nil {
            request.setValue("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1 BtSslRenew/2.9.8", forHTTPHeaderField: "User-Agent")
        }

        // body：字符串（表单/JSON 原始串）或对象（自动 JSON 序列化）
        if let bodyStr = call.getString("data") {
            request.httpBody = bodyStr.data(using: .utf8)
        } else if let bodyObj = call.getObject("data") {
            if let d = try? JSONSerialization.data(withJSONObject: bodyObj, options: []) {
                request.httpBody = d
                if request.value(forHTTPHeaderField: "Content-Type") == nil {
                    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
                }
            }
        }

        // URLSession 使用自定义 delegate：允许自签名证书 + 不自动跟随重定向（交给 JS 层判断 301/302）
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
            var headers: [String: String] = [:]
            if let all = http?.allHeaderFields {
                for (k, v) in all { headers["\(k)"] = "\(v)" }
            }
            let text = data.map { String(data: $0, encoding: .utf8) ?? "" } ?? ""
            call.resolve([
                "status": status,
                "headers": headers,
                "data": text,
                "url": response?.url?.absoluteString ?? urlString
            ])
        }
        task.resume()
    }
}

// MARK: - 允许自签名 HTTPS / 不自动跟随重定向
extension JyHttpPlugin: URLSessionDelegate, URLSessionTaskDelegate {

    public func urlSession(_ session: URLSession,
                           didReceive challenge: URLAuthenticationChallenge,
                           completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
        // 宝塔面板默认自签证书：信任服务端证书
        if challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust,
           let trust = challenge.protectionSpace.serverTrust {
            completionHandler(.useCredential, URLCredential(trust: trust))
            return
        }
        completionHandler(.performDefaultHandling, nil)
    }

    // 不自动跟随 301/302，把重定向状态原样交给 JS 层（Python 版也这么做）
    public func urlSession(_ session: URLSession, task: URLSessionTask,
                           willPerformHTTPRedirection response: HTTPURLResponse,
                           newRequest request: URLRequest,
                           completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}
