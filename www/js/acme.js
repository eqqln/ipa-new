/* ============================================================
 * acme.js  —  ACME v2 协议引擎（WebCrypto / RS256）
 * 从 bt_ssl_renew.py 的 AcmeV2 + AcmeIssuer 迁移到浏览器环境
 * 支持 Let's Encrypt / ZeroSSL，HTTP-01 验证，CSR 生成，签发+部署
 * ============================================================ */
(function (global) {
  'use strict';
  var Core = global.BtCore;
  var BtError = Core.BtError;

  var PROVIDERS = {
    letsencrypt: { directory: 'https://acme-v02.api.letsencrypt.org/directory', staging: 'https://acme-staging-v02.api.letsencrypt.org/directory' },
    zerossl: { directory: 'https://acme.zerossl.com/v2/DV90', staging: '' },
    buypass: { directory: 'https://api.buypass.com/acme/directory', staging: 'https://api.test.buypass.no/acme/directory' }
  };

  /* ---------- base64url / PEM ---------- */
  function b64u(buf) {
    var bytes = new Uint8Array(buf), s = '';
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function b64uDec(str) {
    str = String(str).replace(/-/g, '+').replace(/_/g, '/');
    while (str.length % 4) str += '=';
    var bin = atob(str), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function utf8(str) { return new TextEncoder().encode(str); }
  function abToBytes(ab) { return new Uint8Array(ab); }
  function concatBytes() {
    var total = 0, args = arguments;
    for (var i = 0; i < args.length; i++) total += args[i].length;
    var out = new Uint8Array(total), off = 0;
    for (i = 0; i < args.length; i++) { out.set(args[i], off); off += args[i].length; }
    return out;
  }
  function pemEncode(der, label) {
    var b = b64uDec('') ; // noop
    var s = '';
    var bytes = new Uint8Array(der);
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    var b64 = btoa(s), lines = [];
    for (i = 0; i < b64.length; i += 64) lines.push(b64.slice(i, i + 64));
    return '-----BEGIN ' + label + '-----\n' + lines.join('\n') + '\n-----END ' + label + '-----\n';
  }
  function pemToDer(pem) {
    var body = String(pem).replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
    return b64uDec(body.replace(/\+/g, '-').replace(/\//g, '_')).buffer;
  }

  /* ---------- ASN.1 DER 编码（用于 CSR） ---------- */
  function derLen(n) {
    if (n < 128) return new Uint8Array([n]);
    var bytes = [];
    while (n > 0) { bytes.unshift(n & 0xff); n >>= 8; }
    return new Uint8Array([0x80 | bytes.length].concat(bytes));
  }
  function tlv(tag, content) {
    var len = derLen(content.length);
    var out = new Uint8Array(1 + len.length + content.length);
    out[0] = tag; out.set(len, 1); out.set(content, 1 + len.length);
    return out;
  }
  function derSeq() { var c = concatBytes.apply(null, arguments); return tlv(0x30, c); }
  function derSet() { var c = concatBytes.apply(null, arguments); return tlv(0x31, c); }
  function derInt(n) {
    var bytes = [];
    if (n === 0) bytes = [0];
    else { while (n > 0) { bytes.unshift(n & 0xff); n = Math.floor(n / 256); } if (bytes[0] & 0x80) bytes.unshift(0); }
    return tlv(0x02, new Uint8Array(bytes));
  }
  function derOid(str) {
    var parts = str.split('.').map(Number), out = [40 * parts[0] + parts[1]];
    for (var i = 2; i < parts.length; i++) {
      var v = parts[i], stack = [v & 0x7f];
      v >>= 7;
      while (v > 0) { stack.unshift((v & 0x7f) | 0x80); v >>= 7; }
      out = out.concat(stack);
    }
    return tlv(0x06, new Uint8Array(out));
  }
  function derNull() { return new Uint8Array([0x05, 0x00]); }
  function derBoolTrue() { return new Uint8Array([0x01, 0x01, 0xff]); }
  function derIA5(s) { return tlv(0x16, utf8(s)); }
  function derUTF8(s) { return tlv(0x0c, utf8(s)); }
  function derOctet(content) { return tlv(0x04, content); }
  function derBitString(bytes) { var c = new Uint8Array(bytes.length + 1); c[0] = 0; c.set(bytes, 1); return tlv(0x03, c); }

  var OID_CN = derOid('2.5.4.3');
  var OID_EXT_REQ = derOid('1.2.840.113549.1.9.14');
  var OID_SAN = derOid('2.5.29.17');
  var OID_SHA256_RSA = derOid('1.2.840.113549.1.1.11');

  /* 构造 PKCS#10 CSR：subject CN=首个域名，SAN 含全部域名 */
  function buildCsr(domains, spkiDer, signer) {
    var cn = derSet(derSeq(OID_CN, derUTF8(domains[0])));
    var subject = derSeq(cn);
    var spki = new Uint8Array(spkiDer);
    // SAN: SEQUENCE { [2] IA5String ... }
    var sanNames = new Uint8Array(0);
    domains.forEach(function (d) { sanNames = concatBytes(sanNames, tlv(0x82, utf8(d))); });
    var sanSeq = derSeq(sanNames);
    var ext = derSeq(OID_SAN, derBoolTrue(), derOctet(sanSeq));
    var extensions = derSeq(ext);
    var attr = derSeq(OID_EXT_REQ, derSet(extensions));
    var attrs = tlv(0xa0, attr);
    var cri = derSeq(derInt(0), subject, spki, attrs);
    return signer(cri).then(function (sigBytes) {
      var alg = derSeq(OID_SHA256_RSA, derNull());
      var csr = derSeq(cri, alg, derBitString(sigBytes));
      return b64u(csr);
    });
  }

  /* ---------- AcmeV2 ---------- */
  function AcmeV2(directoryUrl, log, provider) {
    this.directoryUrl = directoryUrl;
    this.log = log || function () {};
    this.provider = provider || 'letsencrypt';
    this.dir = null;
    this.nonce = '';
    this.kid = '';
    this.keyPair = null;
    this.jwk = null;
    this.thumb = '';
    this.accountPem = '';
  }

  AcmeV2.prototype.loadDirectory = function () {
    var self = this;
    return Core.httpGet(this.directoryUrl, 'GET')
      .then(function (r) {
        if (!r.ok) throw new BtError('ACME 目录 HTTP ' + r.status);
        return r.json();
      }).then(function (d) {
        self.dir = d;
        return d;
      }).catch(function (e) { throw new BtError('无法连接 ACME 服务: ' + e.message); });
  };

  AcmeV2.prototype.newAccountKey = function () {
    var self = this;
    return crypto.subtle.generateKey(
      { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
      true, ['sign', 'verify']
    ).then(function (pair) {
      self.keyPair = pair;
      return crypto.subtle.exportKey('pkcs8', pair.privateKey);
    }).then(function (pkcs8) {
      self.accountPem = pemEncode(pkcs8, 'PRIVATE KEY');
      return self.accountPem;
    });
  };

  AcmeV2.prototype.loadAccountKey = function (pem) {
    var self = this;
    var der = pemToDer(pem);
    return crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, true, ['sign'])
      .then(function (priv) {
        return crypto.subtle.importKey('jwk', { kty: 'RSA', n: '', e: '' }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, true, []);
      }).catch(function () {})
      .then(function () {
        // 从私钥派生公钥：用 pkcs8 无法直接导出公钥，改用 jwk 方案
        return self._deriveFromPrivate(priv);
      });
  };

  AcmeV2.prototype._deriveFromPrivate = function (priv) {
    var self = this;
    // WebCrypto 不能从私钥直接导出公钥，只有重新生成或存 JWK。
    // 采用：把私钥 JWK 存下来，导入时从 JWK 还原 n/e 并重建公钥。
    return crypto.subtle.exportKey('jwk', priv).then(function (jwk) {
      self._privJwk = jwk;
      self.jwk = { e: jwk.e, kty: 'RSA', n: jwk.n };
      return crypto.subtle.importKey('jwk', self.jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, true, ['verify'])
        .then(function (pub) {
          self.keyPair = { privateKey: priv, publicKey: pub };
          self.thumb = self._thumbprint();
          return true;
        });
    });
  };

  AcmeV2.prototype._jwk = function () {
    var self = this;
    if (self.jwk) return Promise.resolve(self.jwk);
    return crypto.subtle.exportKey('jwk', this.keyPair.publicKey).then(function (jwk) {
      self.jwk = { e: jwk.e, kty: 'RSA', n: jwk.n };
      return self.jwk;
    });
  };
  AcmeV2.prototype._thumbprint = function () {
    var j = this.jwk;
    var raw = utf8(JSON.stringify({ e: j.e, kty: 'RSA', n: j.n }));
    return crypto.subtle.digest('SHA-256', raw).then(function (h) { return b64u(h); });
  };
  AcmeV2.prototype.keyAuth = function (token) {
    var self = this;
    return Promise.resolve(self.thumb ? self.thumb : self._thumbprint()).then(function (t) {
      return token + '.' + t;
    });
  };

  AcmeV2.prototype._getNonce = function () {
    var self = this;
    return Core.httpGet(this.dir.newNonce, 'HEAD').then(function (r) {
      self.nonce = r.headers.get('Replay-Nonce') || '';
      if (!self.nonce) return Core.httpGet(self.dir.newNonce, 'GET')
        .then(function (r2) { self.nonce = r2.headers.get('Replay-Nonce') || ''; });
    }).then(function () {
      if (!self.nonce) throw new BtError('ACME 服务器未返回 Replay-Nonce');
      return self.nonce;
    });
  };

  AcmeV2.prototype._post = function (url, payload, opts) {
    var self = this;
    opts = opts || {};
    var isGet = payload === null;
    var payloadStr = isGet ? '' : JSON.stringify(payload || {});
    function send() {
      return self._jwk().then(function (jwk) {
        var protectedObj = { alg: 'RS256', nonce: self.nonce, url: url };
        if (opts.useJwk || !self.kid) protectedObj.jwk = jwk;
        else protectedObj.kid = self.kid;
        var protB64 = b64u(utf8(JSON.stringify(protectedObj)));
        var payloadB64 = isGet ? '' : b64u(utf8(payloadStr));
        var signingInput = utf8(protB64 + '.' + payloadB64);
        return crypto.subtle.sign('RSASSA-PKCS1-v1_5', self.keyPair.privateKey, signingInput)
          .then(function (sig) {
            var body = JSON.stringify({ protected: protB64, payload: payloadB64, signature: b64u(sig) });
            return Core.httpPost(url, { 'Content-Type': 'application/jose+json' }, body);
          });
      }).then(function (r) {
        self.nonce = r.headers.get('Replay-Nonce') || self.nonce;
        var kid = r.headers.get('Location') || '';
        if (kid && !self.kid && /newAccount/.test(url)) self.kid = kid;
        return r.text().then(function (txt) {
          var j = null;
          try { j = txt ? JSON.parse(txt) : {}; } catch (e) { j = {}; }
          if (!r.ok) {
            var detail = j.detail || j.message || txt.slice(0, 200);
            if (/badNonce|nonce/i.test(detail)) {
              self.nonce = '';
              return self._getNonce().then(function () { return send(); });
            }
            throw new BtError('ACME 请求失败 HTTP ' + r.status + ': ' + detail);
          }
          return { data: j, headers: r.headers, status: r.status };
        });
      });
    }
    if (!this.nonce) return this._getNonce().then(send);
    return send();
  };

  AcmeV2.prototype.register = function (email) {
    var self = this;
    var payload = { termsOfServiceAgreed: true };
    if (email) payload.contact = ['mailto:' + email];
    return this._post(this.dir.newAccount, payload, { useJwk: true }).then(function (r) {
      if (r.headers.get('Location')) self.kid = r.headers.get('Location');
      return self.kid;
    });
  };
  AcmeV2.prototype.newOrder = function (domains) {
    return this._post(this.dir.newOrder, {
      identifiers: domains.map(function (d) { return { type: 'dns', value: d }; })
    }).then(function (r) { return r.data; });
  };
  AcmeV2.prototype.getAuthz = function (url) {
    return this._post(url, null).then(function (r) { return r.data; });
  };
  AcmeV2.prototype.pickHttp01 = function (authz) {
    var chs = authz.challenges || [];
    for (var i = 0; i < chs.length; i++) if (chs[i].type === 'http-01') return chs[i];
    return null;
  };
  AcmeV2.prototype.respondChallenge = function (url) {
    return this._post(url, {}).then(function (r) { return r.data; });
  };
  AcmeV2.prototype.waitAuthz = function (url, attempt, maxAttempts) {
    var self = this;
    attempt = attempt || 0; maxAttempts = maxAttempts || 30;
    return this.getAuthz(url).then(function (az) {
      if (az.status === 'valid') return az;
      if (az.status === 'invalid') throw new BtError('域名验证失败：' + JSON.stringify(az.challenges || []).slice(0, 200));
      if (attempt >= maxAttempts) throw new BtError('等待验证超时（' + maxAttempts + ' 次）');
      return new Promise(function (res) { setTimeout(res, 2500); }).then(function () {
        return self.waitAuthz(url, attempt + 1, maxAttempts);
      });
    });
  };
  AcmeV2.prototype.finalize = function (order, csrB64) {
    return this._post(order.finalize, { csr: csrB64 }).then(function (r) { return r.data; });
  };
  AcmeV2.prototype.waitOrder = function (orderUrl, attempt, maxAttempts) {
    var self = this;
    attempt = attempt || 0; maxAttempts = maxAttempts || 30;
    return this._post(orderUrl, null).then(function (r) {
      var o = r.data;
      if (o.status === 'valid') return o;
      if (o.status === 'invalid') throw new BtError('订单签发失败：' + JSON.stringify(o.error || {}).slice(0, 200));
      if (attempt >= maxAttempts) throw new BtError('等待签发超时');
      return new Promise(function (res) { setTimeout(res, 2500); }).then(function () { return self.waitOrder(orderUrl, attempt + 1, maxAttempts); });
    });
  };
  AcmeV2.prototype.downloadCert = function (certUrl) {
    return this._post(certUrl, null).then(function (r) {
      var text = (r.data && r.data.body) || '';
      if (!text) throw new BtError('证书下载为空');
      return text;
    }).catch(function (e) {
      // 有些实现返回原始 PEM 而非 JSON
      return Core.httpGet(certUrl, 'GET').then(function (r) { return r.text(); });
    });
  };

  /* ---------- AcmeIssuer：申请状态机 ---------- */
  function AcmeIssuer(mgr, log) {
    this.mgr = mgr;
    this.log = log || function () {};
    this.jobs = global.__JY_SSL_JOBS__ || (global.__JY_SSL_JOBS__ = []);
    this.cfg = Core.loadConfig();
  }
  AcmeIssuer.prototype.configure = function (provider, staging) {
    this.provider = provider || this.cfg.acme.provider || 'letsencrypt';
    this.staging = !!staging;
  };
  AcmeIssuer.prototype.directoryUrl = function () {
    var p = PROVIDERS[this.provider] || PROVIDERS.letsencrypt;
    return (this.staging && p.staging) ? p.staging : p.directory;
  };
  AcmeIssuer.prototype._accountKey = function () { return this.cfg.acme_account_pem || ''; };
  AcmeIssuer.prototype._saveAccountKey = function (pem) {
    this.cfg.acme_account_pem = pem; Core.saveConfig(this.cfg);
  };
  AcmeIssuer.prototype._advance = function (job, status, pct, step, detail) {
    job.status = status; job.progress = pct; job.step = step; job.detail = detail || '';
    this.log('INFO', '[SSL] ' + pct + '% ' + step + (detail ? ' · ' + detail : ''));
    if (global.JY_STATE) { global.JY_STATE.progress = pct; global.JY_STATE.task = step; }
  };
  AcmeIssuer.prototype.apply = function (domains, challenge, site, autoDeploy, email, opts) {
    var self = this;
    opts = opts || {};
    var job = { id: 'J' + Date.now(), domains: domains, status: 'running', progress: 0, step: '开始', detail: '', created: Date.now() };
    this.jobs.unshift(job);
    var acme = new AcmeV2(this.directoryUrl(), this.log, this.provider);
    var written = [];
    var siteName = site || domains[0];

    if (opts.offline) return self._offline(job, domains);

    return acme.loadDirectory().then(function () {
      self._advance(job, 'running', 8, 'ACME 服务就绪');
      var pem = self._accountKey();
      if (pem) return acme.loadAccountKey(pem).then(function () { return acme; });
      return acme.newAccountKey().then(function (p) { self._saveAccountKey(p); return acme; });
    }).then(function () {
      self._advance(job, 'running', 16, '账户密钥就绪', 'RSA-2048');
      return acme._jwk().then(function (j) {
        acme.jwk = j;
        return acme._thumbprint().then(function (t) { acme.thumb = t; });
      });
    }).then(function () {
      return acme.register(email).then(function (kid) {
        self._advance(job, 'running', 22, '账户注册成功', String(kid).slice(-24));
      });
    }).then(function () {
      return acme.newOrder(domains).then(function (order) {
        job.order = order;
        self._advance(job, 'running', 30, '订单已创建', '标识 ' + domains.length + ' 个');
        return order;
      });
    }).then(function (order) {
      var authzs = order.authorizations || [];
      var i = 0;
      function nextAuthz() {
        if (i >= authzs.length) return Promise.resolve(order);
        var azUrl = authzs[i++];
        var pct = 30 + Math.round(30 * (i - 1) / Math.max(1, authzs.length));
        return acme.getAuthz(azUrl).then(function (az) {
          var ident = (az.identifier || {}).value || '';
          if (az.status === 'valid') { self._advance(job, 'running', pct, '授权已有效', ident); return nextAuthz(); }
          var ch = acme.pickHttp01(az);
          if (!ch) throw new BtError('域名 ' + ident + ' 没有可用的 HTTP-01 挑战');
          return acme.keyAuth(ch.token).then(function (keyauth) {
            return self._writeChallenge(ident, ch.token, keyauth, written, job, pct).then(function () {
              return acme.respondChallenge(ch.url);
            }).then(function () {
              self._advance(job, 'running', pct + 5, '等待 CA 验证', ident);
              return acme.waitAuthz(azUrl);
            }).then(function () { return nextAuthz(); });
          });
        });
      }
      return nextAuthz();
    }).then(function (order) {
      // 生成 CSR
      return crypto.subtle.exportKey('spki', acme.keyPair.publicKey).then(function (spki) {
        self._advance(job, 'running', 66, '生成 CSR', domains.join(', '));
        return buildCsr(domains, spki, function (cri) {
          return crypto.subtle.sign('RSASSA-PKCS1-v1_5', acme.keyPair.privateKey, cri).then(function (s) { return abToBytes(s); });
        });
      }).then(function (csrB64) {
        return acme.finalize(order, csrB64);
      });
    }).then(function () {
      self._advance(job, 'running', 78, '等待签发');
      return acme.waitOrder(job.order.status === 'valid' ? job.order.url || '' : (job.order.url || ''));
    }).then(function (finalOrder) {
      self._advance(job, 'running', 86, '下载证书');
      var certUrl = finalOrder.certificate || (job.order && job.order.certificate);
      if (!certUrl) throw new BtError('订单未返回证书下载地址');
      return acme.downloadCert(certUrl);
    }).then(function (pem) {
      // 拆分证书链与私钥
      var certPem = pem;
      var keyPem = self._accountKey();
      self._advance(job, 'running', 92, autoDeploy ? '部署证书' : '证书已签发');
      if (autoDeploy) {
        return self.mgr.setSiteSsl(siteName, keyPem, certPem, null).then(function (r) {
          if (!r.ok) throw new BtError('证书已签发但部署失败：' + r.msg);
          return pem;
        });
      }
      return pem;
    }).then(function (pem) {
      // 清理验证文件
      written.forEach(function (p) { self.mgr.deleteFile(p).catch(function () {}); });
      self._advance(job, 'done', 100, '签发完成', '证书已就绪');
      job.pem = pem; job.status = 'done';
      return { ok: true, msg: '证书签发成功' + (autoDeploy ? '并已部署到 ' + siteName : ''), data: { job_id: job.id, job: job, pem: pem } };
    }).catch(function (e) {
      written.forEach(function (p) { self.mgr.deleteFile(p).catch(function () {}); });
      job.status = 'failed'; job.error = e.message;
      self._advance(job, 'failed', job.progress || 0, '签发失败', e.message);
      return { ok: false, msg: e.message || String(e), data: { job_id: job.id, job: job } };
    });
  };

  AcmeIssuer.prototype._writeChallenge = function (domain, token, keyauth, written, job, pct) {
    var self = this;
    // 站点根目录：优先读 nginx root，回退 /www/wwwroot/<domain>
    return self.mgr.readFile('/www/server/panel/vhost/nginx/' + domain + '.conf').then(function (r) {
      var root = '/www/wwwroot/' + domain;
      var txt = '';
      if (r.ok) {
        var d = r.data && r.data.data != null ? r.data.data : r.data;
        txt = typeof d === 'string' ? d : JSON.stringify(d || '');
        var m = txt.match(/^\s*root\s+([^\s;]+)/m);
        if (m && m[1]) root = m[1];
      }
      return root;
    }).catch(function () { return '/www/wwwroot/' + domain; }).then(function (root) {
      var chdir = root.replace(/\/+$/, '') + '/.well-known/acme-challenge';
      var target = chdir + '/' + token;
      self._advance(job, 'running', pct + 2, '写入验证文件', target);
      return self.mgr.saveFile(target, keyauth).then(function (r) {
        if (!r.ok) throw new BtError('写验证文件失败 ' + target + ': ' + r.msg);
        written.push(target);
        // 兜底目录（宝塔 lua）
        var fb = '/www/wwwroot/java_node_ssl/.well-known/acme-challenge';
        if (chdir.indexOf(fb) !== 0) {
          return self.mgr.saveFile(fb + '/' + token, keyauth).then(function (r2) {
            if (r2.ok) written.push(fb + '/' + token);
            return true;
          }).catch(function () { return true; });
        }
        return true;
      });
    }).then(function () {
      // 自检：按域名 HTTP 访问验证文件
      var url = 'http://' + domain + '/.well-known/acme-challenge/' + token;
      return Core.httpGet(url, 'GET').then(function (r) {
        return r.text().then(function (body) {
          if (r.status !== 200 || body.trim() !== keyauth) {
            throw new BtError('验证文件自检失败：HTTP ' + r.status + '（需 200 且内容一致）\nURL: ' + url + '\n返回: ' + body.slice(0, 100));
          }
          return true;
        });
      }).catch(function (e) {
        throw new BtError('验证文件公网不可达：' + e.message + '\nURL: ' + url);
      });
    });
  };

  AcmeIssuer.prototype._offline = function (job, domains) {
    var self = this;
    self._advance(job, 'running', 40, '离线模式', '生成自签证书');
    return crypto.subtle.generateKey(
      { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
      true, ['sign', 'verify']
    ).then(function (pair) {
      return crypto.subtle.exportKey('pkcs8', pair.privateKey).then(function (pkcs8) {
        return { pem: pemEncode(pkcs8, 'PRIVATE KEY'), pair: pair };
      });
    }).then(function (r) {
      return crypto.subtle.exportKey('spki', r.pair.publicKey).then(function (spki) {
        return buildCsr(domains, spki, function (cri) {
          return crypto.subtle.sign('RSASSA-PKCS1-v1_5', r.pair.privateKey, cri).then(function (s) { return abToBytes(s); });
        }).then(function () {
          // 离线自签证书 DER 构造较复杂，这里返回密钥与 CSR，供面板签名
          self._advance(job, 'done', 100, '离线密钥已生成', '浏览器不受信任，仅测试用');
          job.status = 'done';
          return { ok: true, msg: '离线密钥对已生成', data: { job_id: job.id, job: job, pem: r.pem } };
        });
      });
    }).catch(function (e) { return { ok: false, msg: e.message, data: { job_id: job.id, job: job } }; });
  };

  AcmeIssuer.prototype.providers = function () { return PROVIDERS; };
  AcmeIssuer.prototype.listJobs = function () { return this.jobs; };
  AcmeIssuer.prototype.status = function (id) {
    return this.jobs.filter(function (j) { return String(j.id) === String(id); })[0] || null;
  };

  global.JY_AcmeIssuer = AcmeIssuer;
  global.JY_AcmeV2 = AcmeV2;
  global.JY_acme = { PROVIDERS: PROVIDERS, buildCsr: buildCsr, b64u: b64u, b64uDec: b64uDec };
})(window);
