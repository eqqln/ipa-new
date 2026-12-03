/* ============================================================
 * bt-core.js  —  宝塔面板客户端内核（纯 JS / WebView 可直接运行）
 * 从 bt_ssl_renew.py 逐行迁移，VERSION 与 Python 版保持一致 2.9.8
 * 依赖：无（MD5 / Base64 全部内联实现）
 * ============================================================ */
(function (global) {
  'use strict';

  var VERSION = '2.9.8';

  /* ---------- Base64（UTF-8 安全） ---------- */
  function utf8Encode(str) {
    return unescape(encodeURIComponent(str));
  }
  function b64encode(str) {
    return btoa(utf8Encode(str));
  }
  function b64decode(s) {
    return decodeURIComponent(escape(atob(s)));
  }

  /* ---------- MD5 纯 JS 实现（RFC 1321） ---------- */
  function md5cycles(x, len) {
    x[len >> 5] |= 0x80 << ((len) % 32);
    x[(((len + 64) >>> 9) << 4) + 14] = len;
    var a = 1732584193, b = -271733879, c = -1732584194, d = 271733878;
    for (var i = 0; i < x.length; i += 16) {
      var olda = a, oldb = b, oldc = c, oldd = d;
      a = md5ff(a, b, c, d, x[i], 7, -680876936);
      d = md5ff(d, a, b, c, x[i + 1], 12, -389564586);
      c = md5ff(c, d, a, b, x[i + 2], 17, 606105819);
      b = md5ff(b, c, d, a, x[i + 3], 22, -1044525330);
      a = md5ff(a, b, c, d, x[i + 4], 7, -176418897);
      d = md5ff(d, a, b, c, x[i + 5], 12, 1200080426);
      c = md5ff(c, d, a, b, x[i + 6], 17, -1473231341);
      b = md5ff(b, c, d, a, x[i + 7], 22, -45705983);
      a = md5ff(a, b, c, d, x[i + 8], 7, 1770035416);
      d = md5ff(d, a, b, c, x[i + 9], 12, -1958414417);
      c = md5ff(c, d, a, b, x[i + 10], 17, -42063);
      b = md5ff(b, c, d, a, x[i + 11], 22, -1990404162);
      a = md5ff(a, b, c, d, x[i + 12], 7, 1804603682);
      d = md5ff(d, a, b, c, x[i + 13], 12, -40341101);
      c = md5ff(c, d, a, b, x[i + 14], 17, -1502002290);
      b = md5ff(b, c, d, a, x[i + 15], 22, 1236535329);
      a = md5gg(a, b, c, d, x[i + 1], 5, -165796510);
      d = md5gg(d, a, b, c, x[i + 6], 9, -1069501632);
      c = md5gg(c, d, a, b, x[i + 11], 14, 643717713);
      b = md5gg(b, c, d, a, x[i], 20, -373897302);
      a = md5gg(a, b, c, d, x[i + 5], 5, -701558691);
      d = md5gg(d, a, b, c, x[i + 10], 9, 38016083);
      c = md5gg(c, d, a, b, x[i + 15], 14, -660478335);
      b = md5gg(b, c, d, a, x[i + 4], 20, -405537848);
      a = md5gg(a, b, c, d, x[i + 9], 5, 568446438);
      d = md5gg(d, a, b, c, x[i + 14], 9, -1019803690);
      c = md5gg(c, d, a, b, x[i + 3], 14, -187363961);
      b = md5gg(b, c, d, a, x[i + 8], 20, 1163531501);
      a = md5gg(a, b, c, d, x[i + 13], 5, -1444681467);
      d = md5gg(d, a, b, c, x[i + 2], 9, -51403784);
      c = md5gg(c, d, a, b, x[i + 7], 14, 1735328473);
      b = md5gg(b, c, d, a, x[i + 12], 20, -1926607734);
      a = md5hh(a, b, c, d, x[i + 5], 4, -378558);
      d = md5hh(d, a, b, c, x[i + 8], 11, -2022574463);
      c = md5hh(c, d, a, b, x[i + 11], 16, 1839030562);
      b = md5hh(b, c, d, a, x[i + 14], 23, -35309556);
      a = md5hh(a, b, c, d, x[i + 1], 4, -1530992060);
      d = md5hh(d, a, b, c, x[i + 4], 11, 1272893353);
      c = md5hh(c, d, a, b, x[i + 7], 16, -155497632);
      b = md5hh(b, c, d, a, x[i + 10], 23, -1094730640);
      a = md5hh(a, b, c, d, x[i + 13], 4, 681279174);
      d = md5hh(d, a, b, c, x[i], 11, -358537222);
      c = md5hh(c, d, a, b, x[i + 3], 16, -722521979);
      b = md5hh(b, c, d, a, x[i + 6], 23, 76029189);
      a = md5hh(a, b, c, d, x[i + 9], 4, -640364487);
      d = md5hh(d, a, b, c, x[i + 12], 11, -421815835);
      c = md5hh(c, d, a, b, x[i + 15], 16, 530742520);
      b = md5hh(b, c, d, a, x[i + 2], 23, -995338651);
      a = md5ii(a, b, c, d, x[i], 6, -198630844);
      d = md5ii(d, a, b, c, x[i + 7], 10, 1126891415);
      c = md5ii(c, d, a, b, x[i + 14], 15, -1416354905);
      b = md5ii(b, c, d, a, x[i + 5], 21, -57434055);
      a = md5ii(a, b, c, d, x[i + 12], 6, 1700485571);
      d = md5ii(d, a, b, c, x[i + 3], 10, -1894986606);
      c = md5ii(c, d, a, b, x[i + 10], 15, -1051523);
      b = md5ii(b, c, d, a, x[i + 1], 21, -2054922799);
      a = md5ii(a, b, c, d, x[i + 8], 6, 1873313359);
      d = md5ii(d, a, b, c, x[i + 15], 10, -30611744);
      c = md5ii(c, d, a, b, x[i + 6], 15, -1560198380);
      b = md5ii(b, c, d, a, x[i + 13], 21, 1309151649);
      a = md5ii(a, b, c, d, x[i + 4], 6, -145523070);
      d = md5ii(d, a, b, c, x[i + 11], 10, -1120210379);
      c = md5ii(c, d, a, b, x[i + 2], 15, 718787259);
      b = md5ii(b, c, d, a, x[i + 9], 21, -343485551);
      a = safeAdd(a, olda); b = safeAdd(b, oldb);
      c = safeAdd(c, oldc); d = safeAdd(d, oldd);
    }
    return [a, b, c, d];
  }
  function safeAdd(x, y) { var lsw = (x & 0xffff) + (y & 0xffff); return (((x >> 16) + (y >> 16) + (lsw >> 16)) << 16) | (lsw & 0xffff); }
  function bitRotateLeft(num, cnt) { return (num << cnt) | (num >>> (32 - cnt)); }
  function md5cmn(q, a, b, x, s, t) { return safeAdd(bitRotateLeft(safeAdd(safeAdd(a, q), safeAdd(x, t)), s), b); }
  function md5ff(a, b, c, d, x, s, t) { return md5cmn((b & c) | (~b & d), a, b, x, s, t); }
  function md5gg(a, b, c, d, x, s, t) { return md5cmn((b & d) | (c & ~d), a, b, x, s, t); }
  function md5hh(a, b, c, d, x, s, t) { return md5cmn(b ^ c ^ d, a, b, x, s, t); }
  function md5ii(a, b, c, d, x, s, t) { return md5cmn(c ^ (b | ~d), a, b, x, s, t); }
  function md5(str) {
    // 先转 UTF-8 字节串（每字节一个 charCode<256），再按字节分块
    var bytes = utf8Encode(String(str));
    var x = str2blksMD5(bytes);
    var r = md5cycles(x, bytes.length * 8); // len 为 bit 长度
    var hex = '';
    for (var i = 0; i < 4; i++) hex += hex8(r[i]);
    return hex;
  }
  function str2blksMD5(bytes) {
    var nblk = ((bytes.length + 8) >> 6) + 1, blks = new Array(nblk * 16);
    for (var i = 0; i < nblk * 16; i++) blks[i] = 0;
    for (i = 0; i < bytes.length; i++) blks[i >> 2] |= (bytes.charCodeAt(i) & 0xff) << ((i % 4) * 8);
    blks[i >> 2] |= 0x80 << ((i % 4) * 8);
    return blks;
  }
  function hex8(num) {
    var hex = '';
    for (var i = 0; i < 4; i++) hex += ((num >> (i * 8)) & 0xff).toString(16).padStart(2, '0');
    return hex;
  }

  /* 官方签名: md5(request_time + md5(api_sk)) */
  function makeToken(apiSk, requestTime) {
    return md5(String(requestTime) + md5(apiSk));
  }

  /* ---------- HTTP 抽象层：优先 Capacitor 原生 HTTP（无 CORS），回退 fetch ----------
   * WKWebView 的 fetch 受 CORS 限制，直连任意面板 IP 会被拦。
   * Capacitor HTTP 插件走原生 NSURLSession，绕过 CORS，这是 iOS 上能连面板的关键。
   */
  function capHttp() {
    try {
      var C = global.Capacitor;
      if (!C) return null;
      // 自研 JyHttp 插件（推荐）：URLSession 直连，允许自签证书，无 CORS
      var p = (global.JyHttp) || (C.Plugins && C.Plugins.JyHttp);
      if (p && p.request) return p;
      return null;
    } catch (e) { return null; }
  }
  /* 把 Capacitor HTTP 的返回包成 fetch.Response 兼容对象：
   * ACME 引擎依赖 .ok / .status / .headers.get() / .text() / .json()，缺一不可。 */
  function asResponse(r) {
    var status = parseInt(r.status, 10) || 0;
    var heads = normHeaders(r.headers);
    var raw = (r.data == null) ? '' : (typeof r.data === 'string' ? r.data : JSON.stringify(r.data));
    var textOnce = null;
    return {
      status: status,
      ok: status >= 200 && status < 300,
      headers: heads,
      text: function () { if (textOnce === null) textOnce = raw; return Promise.resolve(textOnce); },
      json: function () { return Promise.resolve().then(function () { return JSON.parse(raw); }); }
    };
  }
  function httpRequest(opts) {
    var p = capHttp();
    if (p && p.request) {
      var capOpts = {
        method: opts.method || 'GET', url: opts.url,
        headers: opts.headers || {}, responseType: 'text'
      };
      if (opts.body != null) capOpts.data = opts.body;
      // webFetchExtra 只在浏览器回退时生效（处理 301/302 不自动跟随）
      capOpts.webFetchExtra = { redirect: opts.redirect || 'manual' };
      return p.request(capOpts).then(asResponse);
    }
    var fOpts = { method: opts.method || 'GET', cache: 'no-store' };
    if (opts.headers) fOpts.headers = opts.headers;
    if (opts.body != null) fOpts.body = opts.body;
    if (opts.redirect) fOpts.redirect = opts.redirect;
    if (opts.mode) fOpts.mode = opts.mode;
    return fetch(opts.url, fOpts);
  }
  function httpPost(url, headers, bodyStr) {
    return httpRequest({ method: 'POST', url: url, headers: headers, body: bodyStr, redirect: 'manual' });
  }
  function httpGet(url, method) {
    return httpRequest({ method: method || 'GET', url: url, redirect: 'manual' });
  }
  function normHeaders(h) {
    var out = {};
    if (!h) return { get: function () { return ''; } };
    if (typeof h.keys === 'function' && typeof h.get === 'function') {
      // 已是 Headers 实例
      return { get: function (name) { return h.get(name) || ''; } };
    }
    Object.keys(h).forEach(function (k) { out[k.toLowerCase()] = h[k]; });
    out.get = function (name) { return out[String(name).toLowerCase()] || ''; };
    return out;
  }

  /* ---------- 配置加密（xor_b64 / unxor_b64） ---------- */
  function xorB64(text, key) {
    key = key || 'jytop2026';
    text = text == null ? '' : String(text);
    var raw = utf8Encode(text), kb = utf8Encode(key), out = new Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i) ^ kb.charCodeAt(i % kb.length);
    return 'x1:' + btoa(String.fromCharCode.apply(null, out));
  }
  function unxorB64(data, key) {
    key = key || 'jytop2026';
    if (!data) return '';
    var s = String(data).trim();
    if (!s) return '';
    var body = s, forced = false;
    if (s.indexOf('x1:') === 0) { body = s.slice(3); forced = true; }
    else if (s.length < 40 || s.length % 4 !== 0) return s;
    try {
      var raw = atob(body), kb = utf8Encode(key), out = new Array(raw.length);
      for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i) ^ kb.charCodeAt(i % kb.length);
      var bytes = new Uint8Array(out);
      var decoded = new TextDecoder('utf-8').decode(bytes);
      if (forced || isPrintable(decoded)) return decoded;
      return s;
    } catch (e) { return forced ? '' : s; }
  }
  function isPrintable(s) {
    if (!s) return false;
    for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i); if (c < 0x20 || c > 0x7e) return false; }
    return true;
  }

  /* ---------- 本地存储（对应 config.json / profiles / 缓存） ---------- */
  var STORE_KEY = 'jy_bt_config_v1';
  function defaultConfig() {
    return {
      url: '', key: '', cookie: '', days: 30, workers: 8,
      deploy: true, verify: true, include_expired: false, only_acme: false,
      profiles: [], acme: { provider: 'letsencrypt', staging: false, http_port: 80 },
      remote: { enable: false, host: '', port: 22, user: 'root', root: '', key_path: '', password: '' },
      dbgateway: {}
    };
  }
  function loadConfig() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return defaultConfig();
      var cfg = JSON.parse(raw), def = defaultConfig();
      for (var k in def) if (!(k in cfg)) cfg[k] = def[k];
      return cfg;
    } catch (e) { return defaultConfig(); }
  }
  function saveConfig(cfg) {
    localStorage.setItem(STORE_KEY, JSON.stringify(cfg));
    return true;
  }
  function activeProfile() {
    var cfg = loadConfig();
    for (var i = 0; i < cfg.profiles.length; i++) if (cfg.profiles[i].active) return cfg.profiles[i];
    return null;
  }

  /* ---------- 通用错误 ---------- */
  function BtError(msg, code) { this.message = msg; this.code = code || ''; this.name = 'BtError'; }
  BtError.prototype.toString = function () { return this.message; };

  /* ---------- BtClient：签名 + POST + 协议嗅探 ---------- */
  function normalizeBaseUrl(url) {
    url = String(url || '').trim().replace(/^["']+|["']+$/g, '');
    url = url.replace(/[\s\u200b\u200c\u200d\ufeff]+/g, '');
    var i = url.indexOf('#'); if (i >= 0) url = url.slice(0, i);
    i = url.indexOf('?'); if (i >= 0) url = url.slice(0, i);
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    return url.replace(/\/+$/, '');
  }

  function BtClient(baseUrl, apiSk, cookie, timeout) {
    this.base = normalizeBaseUrl(baseUrl);
    this.api_sk = unxorB64(apiSk || '');
    this.cookie = unxorB64(cookie || '');
    this.timeout = timeout || 30;
    this.ts_mode = 's';
    this.auth_fail_count = 0;
    this.verify_ssl = true; // WKWebView 走系统 TLS
    this._baseReady = null;   // 安全入口候选地址探测（懒执行，缓存 Promise）
    this._baseNote = '';      // 探测结论，诊断时上报
  }
  BtClient.prototype._buildParams = function (action, extra, ts) {
    if (ts == null) ts = this.ts_mode === 'ms' ? Date.now() : Math.floor(Date.now() / 1000);
    var params = { request_time: String(ts) };
    if (this.api_sk) params.request_token = makeToken(this.api_sk, ts);
    if (action) params.action = action;
    if (extra) for (var k in extra) { if (extra[k] != null) params[k] = String(extra[k]); }
    return params;
  };
  function isAuthErrMsg(text) {
    return /密钥|签名|令牌|认证|鉴权|授权失败|token|signature|unauthorized|api key|secret/i.test(text);
  }
  /* 探测某个 base 是否为可用 API 根：能拿到 JSON（含 status 字段）即视为连通。
     宝塔 API 挂在端口根，安全入口 HTML 没有 status 字段 → 判失败。 */
  BtClient.prototype._probeBase = function (base) {
    var form = this._buildParams('GetSystemTotal', {});
    var body = [];
    for (var k in form) body.push(encodeURIComponent(k) + '=' + encodeURIComponent(form[k]));
    var headers = {
      'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 BtSslRenew/' + VERSION,
      'Accept': 'application/json, text/plain, */*',
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8'
    };
    if (this.cookie) headers['Cookie'] = this.cookie;
    var probeUrl = base + '/system';
    return httpPost(probeUrl, headers, body.join('&')).then(function (resp) {
      if (resp.status < 200 || resp.status >= 400) return false;
      return resp.text();
    }).then(function (text) {
      if (typeof text !== 'string') return false;
      try {
        var d = JSON.parse(text);
        return !!(d && (d.status !== undefined || d.msg !== undefined));
      } catch (e) { return false; }
    }).catch(function () { return false; });
  };
  /* 懒探测：base 带安全入口段时，优先剥离成 http(s)://host:port 根地址。
     与 Python 原版 _discover_base 一致：根地址通就用根地址，否则退回带入口的。 */
  BtClient.prototype._ensureBase = function () {
    var self = this;
    if (this._baseReady) return this._baseReady;
    var m = /^(https?:\/\/[^/]+)(\/.*)?$/.exec(this.base);
    var root = m ? m[1] : this.base;
    var hasPath = !!(m && m[2] && m[2].replace(/\/+$/, ''));
    if (!hasPath) {
      this._baseNote = '地址为根地址，无需探测';
      this._baseReady = Promise.resolve(this.base);
      return this._baseReady;
    }
    var original = this.base;
    this._baseReady = self._probeBase(root).then(function (ok) {
      if (ok) { self.base = root; self._baseNote = '已自动剥离安全入口段，改用根地址'; return root; }
      self._baseNote = '根地址探测未通过，保留原安全入口地址';
      return original;
    }).catch(function () {
      self._baseNote = '探测异常，保留原安全入口地址';
      return original;
    });
    return this._baseReady;
  };
  BtClient.prototype.post = function (module, action, extra, opts) {
    var self = this;
    return this._ensureBase().then(function () { return self._post(module, action, extra, opts); });
  };
  BtClient.prototype._post = function (module, action, extra, opts) {
    var self = this;
    opts = opts || {};
    var route = String(module || '').trim().replace(/^\/+|\/+$/g, '');
    var url = this.base + '/' + route;
    var form = this._buildParams(action, extra);
    var body = [];
    for (var k in form) body.push(encodeURIComponent(k) + '=' + encodeURIComponent(form[k]));
    var headers = {
      'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 BtSslRenew/' + VERSION,
      'Accept': 'application/json, text/plain, */*',
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8'
    };
    if (this.cookie) headers['Cookie'] = this.cookie;
    return httpPost(url, headers, body.join('&')).then(function (resp) {
      if ([301, 302, 303, 307, 308].indexOf(resp.status) >= 0)
        throw new BtError('接口被重定向（HTTP ' + resp.status + '），可能强制 HTTPS 或安全入口地址不对');
      if (resp.status === 404) throw new BtError('接口 404：端口错 / 面板版本低 / 安全入口串错');
      if (resp.status === 401 || resp.status === 403) throw new BtError('HTTP ' + resp.status + '：密钥错 / 未开 API / IP 白名单');
      return resp.text();
    }).then(function (text) {
      var data;
      try { data = JSON.parse(text); }
      catch (e) {
        if (/token|签名|request_time/i.test(text) && opts.retrySign !== false && self.ts_mode === 's') {
          self.ts_mode = 'ms';
          var e2 = new BtError('签名时间戳精度切换');
          e2.retry = true; throw e2;
        }
        var head = text.replace(/<[^>]+>/g, '').trim().slice(0, 120);
        throw new BtError('面板返回非 JSON（可能返回了网页）：' + (head || '(空)'));
      }
      var status = data.status;
      var bad = status === false || status === 0 || status === 'false' || status === 'error' || status === 'fail' || status === 'failed' || status === '0';
      if (bad) {
        var msg = String(data.msg || data.message || '');
        if (isAuthErrMsg(msg)) {
          self.auth_fail_count++;
          if (opts.retrySign !== false && self.ts_mode === 's') { self.ts_mode = 'ms'; var e3 = new BtError(msg); e3.retry = true; throw e3; }
          throw new BtError('API 密钥校验失败：' + msg, 'auth');
        }
        if (/白名单|IP.*校验|ip.*limit/i.test(msg)) throw new BtError('IP 白名单拦截：' + msg, 'ipblocked');
        throw new BtError(msg || '面板返回失败');
      }
      self.auth_fail_count = 0;
      return data;
    }).catch(function (err) {
      if (err && err.retry && opts.retrySign !== false) {
        var o2 = Object.assign({}, opts, { retrySign: false });
        return self.post(module, action, extra, o2);
      }
      throw err;
    });
  };
  BtClient.prototype.testConnection = function () {
    return this.post('system', 'GetSystemTotal').then(function (d) {
      return { ok: true, msg: '连接成功', data: d };
    });
  };
  BtClient.prototype.getSites = function () {
    var c = this;
    return c.post('data', 'getData', { table: 'sites', limit: 99999, p: 1, type: -1, order: 'id desc', tojs: 'sites', search: '' })
      .then(function (d) { return (d && d.data) || []; })
      .catch(function () {
        return c.post('site', 'GetSiteList', { p: 1, limit: 99999, type: -1, tojs: 'sites' })
          .then(function (d) { return (d && d.data) || []; });
      });
  };

  /* ---------- 导出 ---------- */
  global.BtCore = {
    VERSION: VERSION,
    md5: md5, makeToken: makeToken, b64encode: b64encode, b64decode: b64decode,
    xorB64: xorB64, unxorB64: unxorB64,
    loadConfig: loadConfig, saveConfig: saveConfig, defaultConfig: defaultConfig,
    activeProfile: activeProfile, normalizeBaseUrl: normalizeBaseUrl,
    httpRequest: httpRequest, httpPost: httpPost, httpGet: httpGet,
    capHttp: capHttp,
    BtClient: BtClient, BtError: BtError
  };
})(window);
