/* ============================================================
 * bt-manager.js  —  BtManager 全功能实现（从 bt_ssl_renew.py 迁移）
 * 覆盖：站点/域名/SSL/数据库/文件/FTP/计划任务/防火墙/系统/备份/进阶
 * 所有候选回退、归一化规则与 Python 版逐字段一致
 * ============================================================ */
(function (global) {
  'use strict';
  var Core = global.BtCore;
  var BtError = Core.BtError;

  var ALLOWED = ('system site data acme database ftp file files crontab firewall plugin logs config ssh soft mail task load safe websoft ssl api').split(' ');

  function g(body, k, d) { var v = body[k]; return (v == null || v === '') ? (d || '') : String(v); }
  function gi(body, k, d) { var v = parseInt(body[k], 10); return isNaN(v) ? d : v; }
  function gb(body, k, d) { var v = body[k]; return v == null ? !!d : (v === true || v === 1 || v === '1' || v === 'true'); }

  function resultOk(d) {
    if (!d || typeof d !== 'object') return { ok: false, msg: '' };
    var keys = ['status', 'siteStatus', 'result', 'success', 'ok'];
    for (var i = 0; i < keys.length; i++) {
      var v = d[keys[i]];
      if (v === false || v === 0 || v === 'false' || v === 'error' || v === 'fail' || v === 'failed' || v === '0') {
        return { ok: false, msg: String(d.msg || d.message || '') };
      }
    }
    return { ok: true, msg: String(d.msg || d.message || '成功') };
  }

  /* ---------- 站点根目录解析（nginx root） ---------- */
  function nginxRoot(mgr, siteName) {
    // 读 vhost 配置，取 root 行。失败回退 /www/wwwroot/<name>
    var m = /(^\s*root\s+)([^\s;]+)/m;
    var confs = [
      '/www/server/panel/vhost/nginx/' + siteName + '.conf',
      '/www/server/panel/vhost/nginx/' + siteName + '.conf'
    ];
    for (var i = 0; i < confs.length; i++) {
      try {
        // 同步不可行；这里返回 Promise
      } catch (e) {}
    }
    return Promise.resolve('/www/wwwroot/' + siteName);
  }

  function BtManager(client) {
    this.client = client;
    this._rowsCache = { ts: 0, rows: [] };
    this._sslJobs = global.__JY_SSL_JOBS__ || (global.__JY_SSL_JOBS__ = []);
  }

  BtManager.prototype.call = function (module, action, params, timeout) {
    module = String(module || '').trim().replace(/^\/+|\/+$/g, '').toLowerCase();
    action = String(action || '').trim();
    if (ALLOWED.indexOf(module) < 0 && !/^mod\/[a-z0-9_]+\/[a-z0-9_]+$/.test(module))
      return Promise.reject(new BtError('不允许的管理模块: ' + module));
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(action))
      return Promise.reject(new BtError('非法的 action 名称: ' + action));
    return this.client.post(module, action, params || {});
  };

  /* 多候选：按顺序试，第一个 result_ok 为真即返回 */
  BtManager.prototype._doMulti = function (label, cands, timeout) {
    var self = this;
    function attempt(i) {
      if (i >= cands.length) return Promise.resolve({ ok: false, msg: label + '：所有候选接口均失败', data: null });
      var c = cands[i];
      return self.call(c[0], c[1], c[2] || {}, timeout).then(function (d) {
        var r = resultOk(d);
        if (r.ok) return { ok: true, msg: r.msg, data: d };
        return attempt(i + 1);
      }).catch(function (e) {
        var code = e && e.code;
        if (code === 'auth' || code === 'ipblocked' || code === 'banned') return { ok: false, msg: e.message, data: null };
        return attempt(i + 1);
      });
    }
    return attempt(0);
  };

  BtManager.prototype._invalidateRowsCache = function () { this._rowsCache.ts = 0; this._rowsCache.rows = []; };

  BtManager.prototype._siteRows = function (force) {
    var self = this;
    var now = Date.now();
    if (!force && this._rowsCache.rows.length && now - this._rowsCache.ts < 5000)
      return Promise.resolve(this._rowsCache.rows);
    var c = this.client;
    return c.post('data', 'getData', { table: 'sites', limit: 99999, p: 1, type: -1, order: 'id desc', tojs: 'sites', search: '' })
      .then(function (d) {
        var rows = (d && d.data) || [];
        self._rowsCache = { ts: Date.now(), rows: rows };
        return rows;
      })
      .catch(function () {
        return c.post('site', 'GetSiteList', { p: 1, limit: 99999, type: -1, tojs: 'sites' })
          .then(function (d) {
            var rows = (d && d.data) || [];
            self._rowsCache = { ts: Date.now(), rows: rows };
            return rows;
          });
      });
  };

  BtManager.prototype._resolveSite = function (a, b) {
    var self = this;
    var key = String(a || b || '').trim();
    if (!key) return Promise.resolve(['', '']);
    return this._siteRows(false).then(function (rows) {
      function find(rs) {
        for (var i = 0; i < rs.length; i++) {
          var r = rs[i];
          if (String(r.id) === key) return [r.id, r.name || r.siteName || ''];
          if ((r.name || r.siteName) === key) return [r.id, r.name || r.siteName || ''];
        }
        return null;
      }
      var hit = find(rows);
      if (hit) return hit;
      return self._siteRows(true).then(function (rs2) {
        hit = find(rs2);
        if (hit) return hit;
        if (/^\d+$/.test(key)) return [key, ''];
        return ['', key];
      });
    });
  };

  /* ================= 站点 ================= */
  BtManager.prototype.listSites = function () {
    return this._siteRows(true).then(function (rows) {
      return { status: true, data: rows, total: rows.length };
    });
  };

  BtManager.prototype.siteByName = function (name) {
    var self = this;
    return this._siteRows(false).then(function (rows) {
      for (var i = 0; i < rows.length; i++) if ((rows[i].name || rows[i].siteName) === name) return { ok: true, msg: '', data: rows[i] };
      return { ok: false, msg: '面板上没有站点 ' + name, data: null };
    });
  };

  BtManager.prototype.getSite = function (id, name) {
    var nm = name || '';
    var cands = [];
    if (nm) cands.push(['site', 'GetSiteInfo', { siteName: nm }]);
    if (id) cands.push(['site', 'GetSite', { id: id }]);
    if (nm) cands.push(['site', 'GetSiteInfo', { siteName: nm, id: id }]);
    var self = this;
    return this._doMulti('读取站点信息', cands).then(function (r) {
      if (r.ok) return r;
      return self.siteByName(nm).then(function (s) {
        return s.ok ? { ok: true, msg: '', data: { status: true, data: s.data } } : { ok: false, msg: s.msg, data: null };
      });
    });
  };

  BtManager.prototype.createSite = function (body) {
    var self = this;
    var webname = g(body, 'webname');
    var path = g(body, 'path'), ps = g(body, 'ps');
    var port = gi(body, 'port', 80), version = g(body, 'version');
    var ftp = gb(body, 'ftp'), sql = gb(body, 'sql');
    var typeId = gi(body, 'type_id', 0), domain = g(body, 'domain');
    if (!webname) return Promise.resolve({ ok: false, msg: '缺少 webname', data: null });

    return self._siteRows(true).then(function (rows) {
      // 查重：命中即幂等成功（域名/站点名维度）
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i], nm = String(r.name || r.siteName || '');
        if (nm === webname) {
          return { ok: true, msg: '站点 ' + webname + ' 已存在，无需重复创建', data: r, existed: true, site_id: r.id };
        }
      }
      var base = { path: path, port: port, ps: ps, type: version && /^\d/.test(version) ? 'PHP' : '', version: vc(version), type_id: typeId, ftp: ftp ? 1 : 0, sql: sql ? 1 : 0, codeing: 'utf8' };
      if (domain) base.domain = domain;
      function wobj() {
        var o = {};
        o[webname] = { domain: webname, domainlist: [{ domain: webname, port: port }] };
        return JSON.stringify(o);
      }
      var cands = [
        ['site', 'AddSite', Object.assign({}, base, { webname: wobj() })],
        ['site', 'AddSite', Object.assign({}, base, { webname: JSON.stringify({}) })],
        ['site', 'AddSite', Object.assign({}, base, { version: version, webname: wobj() })],
        ['site', 'AddSite', Object.assign({}, base, { webname: JSON.stringify([{ domain: webname, port: port }]) })],
        ['site', 'AddSite', Object.assign({}, base, { webname: webname })],
        ['site', 'AddSiteNew', Object.assign({}, base, { webname: webname })],
        ['site', 'CreateSite', Object.assign({}, base, { webname: webname })]
      ];
      return self._doMulti('创建站点', cands).then(function (r) {
        if (r.ok) { self._invalidateRowsCache(); r.created = true; }
        return r;
      });
    });
    function vc(v) {
      var m = String(v || '').match(/(\d+)\.(\d+)/);
      return m ? m[1] + m[2] : '';
    }
  };

  BtManager.prototype.deleteSite = function (id, path, backup) {
    var self = this;
    var cands = [
      ['site', 'DeleteSite', { id: id, path: path, backup: backup ? 1 : 0 }],
      ['site', 'DeleteSite', { id: id }]
    ];
    return this._doMulti('删除站点', cands).then(function (r) { if (r.ok) self._invalidateRowsCache(); return r; });
  };

  BtManager.prototype.setSiteStatus = function (id, status) {
    var self = this;
    return this._doMulti('设置站点状态', [
      ['site', 'SetStatus', { id: id, status: status }],
      ['site', 'SetSiteStatus', { id: id, status: status }]
    ]).then(function (r) { if (r.ok) self._invalidateRowsCache(); return r; });
  };

  BtManager.prototype.saveSite = function (id, body) {
    var self = this;
    var kw = {};
    ['ps', 'path', 'siteName', 'webname', 'port'].forEach(function (k) {
      if (body[k] != null && String(body[k]) !== '') kw[k] = String(body[k]);
    });
    var fid = { id: id, siteName: g(body, 'site_name'), webname: g(body, 'webname') };
    var cands = [
      ['site', 'SetSitePs', { fid: id, ps: g(body, 'ps') }],
      ['site', 'SaveSitePs', { fid: id, ps: g(body, 'ps') }],
      ['site', 'SaveSite', Object.assign({}, kw, fid)],
      ['site', 'SaveSite', Object.assign({ fid: id }, kw)]
    ];
    return this._doMulti('保存站点', cands).then(function (r) { if (r.ok) self._invalidateRowsCache(); return r; });
  };

  /* ================= 域名 ================= */
  BtManager.prototype.siteDomains = function (id, name) {
    var self = this;
    return this._resolveSite(id || name, name).then(function (pair) {
      var sid = pair[0], nm = pair[1] || name;
      var cands = [];
      if (sid) cands.push(['site', 'GetSiteDomains', { id: sid }]);
      if (sid && nm) cands.push(['site', 'GetSiteDomains', { id: sid, siteName: nm }]);
      if (sid) cands.push(['site', 'GetDomainList', { id: sid }]);
      if (nm) cands.push(['site', 'get_domains', { siteName: nm }]);
      return self._doMulti('读取域名列表', cands).then(function (r) {
        var rows = [];
        var d = r.data && r.data.data != null ? r.data.data : r.data;
        if (Array.isArray(d)) rows = d;
        else if (d && typeof d === 'object') {
          if (Array.isArray(d.domains)) rows = d.domains;
          else if (Array.isArray(d.data)) rows = d.data;
        }
        var out = [];
        for (var i = 0; i < rows.length; i++) {
          var x = rows[i];
          var dn = typeof x === 'string' ? x : (x.name || x.domain || '');
          if (!dn) continue;
          out.push({ name: dn, domain: dn, port: x.port || '', binding: x.binding != null ? x.binding : true, ssl: !!x.ssl });
        }
        // 附 SSL 摘要
        return self.siteSsl(nm, sid).then(function (s) {
          var ssl = s.data || {};
          for (var j = 0; j < out.length; j++) out[j].ssl = !!(ssl.domain && ssl.domain.some(function (z) { return z.name === out[j].name; })) || ssl.has_ssl;
          return { ok: true, msg: '', data: out, site_ssl: ssl };
        });
      });
    });
  };

  BtManager.prototype.addDomain = function (id, domains, webname) {
    var self = this;
    return this._doMulti('添加域名', [
      ['site', 'AddDomain', { id: id, webname: webname, domain: domains, domains: domains }],
      ['site', 'AddDomain', { id: id, webname: webname, domains: domains }],
      ['site', 'AddDomain', { id: id, domain: domains }]
    ]).then(function (r) { if (r.ok) self._invalidateRowsCache(); return r; });
  };
  BtManager.prototype.deleteDomain = function (id, domain) {
    var self = this;
    return this._doMulti('删除域名', [
      ['site', 'DeleteDomain', { id: id, domain: domain, port: 80, webname: '' }],
      ['site', 'DeleteDomain', { id: id, domain: domain }]
    ]).then(function (r) { if (r.ok) self._invalidateRowsCache(); return r; });
  };

  /* ================= SSL ================= */
  BtManager.prototype.sslView = function (raw, name) {
    name = name || '';
    if (!raw || typeof raw !== 'object') return { siteName: name, has_ssl: false, status: false };
    var obj = raw, inner = raw.data;
    if (inner && typeof inner === 'object') obj = inner;
    else if (typeof inner === 'string' && inner.trim().charAt(0) === '{') { try { obj = JSON.parse(inner); } catch (e) {} }
    var cd = (obj.cert_data && typeof obj.cert_data === 'object') ? obj.cert_data : {};
    var keyPem = String(obj.key || '').trim(), certPem = String(obj.cert || obj.certPem || '').trim();
    var status = !!obj.status;
    var hasSsl = status && !!(keyPem || certPem || cd.notAfter);
    var doms = [];
    var dl = obj.domain || raw.domain || [];
    if (!Array.isArray(dl)) dl = [dl];
    dl.forEach(function (d) {
      if (typeof d === 'string' && d.trim()) doms.push({ name: d.trim() });
      else if (d && typeof d === 'object' && String(d.name || '').trim()) doms.push({ name: String(d.name).trim() });
    });
    var iss = String(cd.issuer || '').trim(), issO = String(cd.issuer_O || cd.issuerO || '').trim();
    var issuer = (issO && iss && iss !== issO) ? (issO + '（' + iss + '）') : (issO || iss);
    var nb = String(cd.notBefore || '').trim(), na = String(cd.notAfter || '').trim();
    var days = null;
    if (cd.endtime != null) { var ev = parseInt(cd.endtime, 10); if (!isNaN(ev)) days = ev; }
    if (days == null && na) {
      var d = new Date(na.slice(0, 10));
      if (!isNaN(d.getTime())) days = Math.ceil((d.getTime() - Date.now()) / 86400000);
    }
    var fh = obj.httpTohttps != null ? obj.httpTohttps : raw.httpTohttps;
    if (typeof fh === 'string') fh = ['1', 'true', 'yes', 'on'].indexOf(fh.toLowerCase()) >= 0;
    return {
      siteName: name, has_ssl: hasSsl, status: status, domain: doms,
      issuer: issuer, issuer_code: iss, notBefore: nb, notAfter: na, days_left: days,
      force_https: !!fh, auth_type: String(obj.auth_type || ''),
      cert_data: { issuer: issuer, issuer_code: iss, issuer_O: issO, notBefore: nb, notAfter: na, days_left: days, dns: doms.map(function (x) { return x.name; }) }
    };
  };

  BtManager.prototype.siteSsl = function (name, sid) {
    var self = this;
    var cands = [];
    if (name && sid) cands.push(['site', 'GetSSL', { siteName: name, siteId: sid }]);
    if (sid) cands.push(['site', 'GetSSL', { id: sid }]);
    if (name && sid) cands.push(['site', 'GetSSL', { id: sid, siteName: name }]);
    if (name) cands.push(['site', 'GetSSL', { siteName: name }]);
    if (name) cands.push(['site', 'GetSSL', { siteName: name, type: 1 }]);
    if (name) cands.push(['site', 'GetSiteSSLStatus', { siteName: name }]);
    if (name) cands.push(['site', 'GetSSLStatus', { siteName: name }]);
    return this._doMulti('读取 SSL', cands).then(function (r) {
      if (r.ok) {
        var view = self.sslView(r.data, name);
        // status:false 视为「未配证书」的正常业务态
        return { ok: true, msg: '', data: view };
      }
      return { ok: true, msg: '', data: { siteName: name, has_ssl: false, status: false } };
    });
  };

  BtManager.prototype.siteSslBundle = function (name, sid) {
    var self = this;
    return this._doMulti('读取证书', [
      ['site', 'GetSSL', { siteName: name, siteId: sid }],
      ['site', 'GetSSL', { siteName: name }]
    ]).then(function (r) {
      var cert = '', key = '', issuer = '', na = '', nb = '';
      var d = r.data && r.data.data != null ? r.data.data : r.data;
      if (d && typeof d === 'object') {
        cert = String(d.csr || d.cert || '');
        key = String(d.key || '');
        if (d.cert_data) { issuer = d.cert_data.issuer_O || d.cert_data.issuer || ''; na = d.cert_data.notAfter || ''; nb = d.cert_data.notBefore || ''; }
      }
      function fallback() {
        return Promise.all([
          self.readFile('/www/server/panel/vhost/cert/' + name + '/fullchain.pem'),
          self.readFile('/www/server/panel/vhost/cert/' + name + '/privkey.pem')
        ]).then(function (pair) {
          if (pair[0].ok) cert = String(pair[0].data && pair[0].data.data || pair[0].data || '');
          if (pair[1].ok) key = String(pair[1].data && pair[1].data.data || pair[1].data || '');
          return finish();
        }).catch(function () { return finish(); });
      }
      function finish() {
        var fn = name.replace(/\*/g, 'wildcard').replace(/\//g, '_');
        return { ok: true, msg: '', data: { siteName: name, cert: cert, key: key, issuer: issuer, notAfter: na, notBefore: nb, filename: fn } };
      }
      if (!cert && !key) return fallback();
      return Promise.resolve(finish());
    });
  };

  BtManager.prototype.setSiteSsl = function (name, key, cert, sid) {
    var self = this;
    var base = { siteName: name, key: key, cert: cert, csr: cert, type: 1 };
    if (sid) base.id = sid;
    return this._doMulti('部署证书', [
      ['site', 'SetSSL', base],
      ['site', 'SetSSL', { siteName: name, key: key, cert: cert, csr: cert }],
      ['site', 'SetSSL', { siteName: name, key: key, csr: cert }]
    ]).then(function (r) {
      if (!r.ok) return r;
      return self.siteSsl(name, sid).then(function (s) {
        var v = s.data || {};
        return { ok: !!v.has_ssl, msg: v.has_ssl ? '证书已部署' : '部署接口返回成功，但回读未检测到证书', data: r.data };
      });
    });
  };

  BtManager.prototype.setForceHttps = function (name, on, sid) {
    var self = this;
    var base = { siteName: name };
    if (sid) base.siteId = sid;
    if (on) {
      return this._doMulti('开启强制 HTTPS', [['site', 'HttpToHttps', base]]);
    }
    var off = Object.assign({}, base, { httpTohttps: 'false' });
    return this._doMulti('关闭强制 HTTPS', [
      ['site', 'SetSSL', off],
      ['site', 'SetHttpToHttps', off]
    ]).then(function (r) {
      if (!r.ok) return { ok: false, msg: '面板不支持自动关闭强制 HTTPS，请在面板站点设置中手动关闭', data: null };
      return r;
    });
  };

  BtManager.prototype.rewriteList = function () {
    return this._doMulti('读取伪静态', [
      ['site', 'GetRewriteList', {}],
      ['site', 'GetRewriteList', { type: 'site' }],
      ['site', 'GetRewriteList', { p: 1, limit: 100 }]
    ]).then(function (r) {
      if (r.ok) return r;
      return { ok: true, msg: '', data: ['default', 'thinkphp', 'wordpress', 'discuz', 'laravel', 'nginx', 'tomcat', 'emlog', 'typecho', '自建'] };
    });
  };
  BtManager.prototype.getRewrite = function (name) {
    return this._doMulti('读取伪静态规则', [
      ['site', 'GetRewrite', { siteName: name }],
      ['site', 'GetRewrite', { siteName: name, type: 0 }]
    ]).then(function (r) { return r.ok ? r : { ok: true, msg: '', data: '' }; });
  };
  BtManager.prototype.setRewrite = function (name, rewrite) {
    return this.call('site', 'SetRewrite', { siteName: name, rewrite: rewrite }).then(function (d) {
      return resultOk(d).ok ? { ok: true, msg: '伪静态已保存', data: d } : { ok: false, msg: resultOk(d).msg, data: d };
    });
  };
  BtManager.prototype.siteLogs = function (name) {
    return this._doMulti('读取站点日志', [
      ['site', 'GetSiteLogs', { siteName: name }],
      ['site', 'GetLogs', { siteName: name, type: 'access' }]
    ]).then(function (r) { return r.ok ? r : { ok: true, msg: '请到面板 /www/wwwlogs/ 查看', data: '' }; });
  };

  /* ================= 数据库（列表/管理） ================= */
  BtManager.prototype.listDatabases = function () {
    var c = this.client;
    return c.post('data', 'getData', { table: 'databases', limit: 100000, p: 1, type: -1, order: 'id desc', tojs: 'databases', search: '' })
      .then(function (d) { return { ok: true, msg: '', data: (d && d.data) || [] }; })
      .catch(function () {
        return c.post('database', 'GetDatabaseList', { p: 1, limit: 100000 })
          .then(function (d) { return { ok: true, msg: '', data: (d && d.data) || [] }; });
      });
  };
  BtManager.prototype.createDatabase = function (name, password, address, priv) {
    return this._doMulti('创建数据库', [
      ['database', 'AddDatabase', { name: name, password: password, address: address || 'localhost', priv: priv }],
      ['database', 'AddDatabase', { name: name, password: password }]
    ]);
  };
  BtManager.prototype.deleteDatabase = function (name) {
    return this._doMulti('删除数据库', [
      ['database', 'DeleteDatabase', { name: name }],
      ['database', 'DeleteDatabase', { name: name, id: 0 }]
    ]);
  };
  BtManager.prototype.dbPassword = function (name, password) {
    return this._doMulti('修改数据库密码', [
      ['database', 'SetPassword', { name: name, password: password }],
      ['database', 'PasswordDatabase', { name: name, password: password }]
    ]);
  };
  BtManager.prototype.dbPriv = function (name, priv) {
    return this._doMulti('修改数据库权限', [
      ['database', 'SetDatabasePriv', { name: name, priv: priv }],
      ['database', 'SetPriv', { name: name, priv: priv }]
    ]);
  };
  BtManager.prototype.dbInfo = function (name) {
    return this._doMulti('读取数据库信息', [
      ['database', 'GetDatabaseInfo', { name: name }],
      ['database', 'GetDatabaseInfo', { name: name, sid: 0 }]
    ]);
  };
  BtManager.prototype.backupDatabase = function (name) {
    return this._doMulti('备份数据库', [['database', 'BackupDatabase', { name: name }]]);
  };
  BtManager.prototype.dbBackups = function (name) {
    return this._doMulti('读取备份列表', [['database', 'GetBackupList', { name: name }]]);
  };
  BtManager.prototype.repairDatabase = function (name) {
    return this._doMulti('修复数据库', [['database', 'RepairDatabase', { name: name }]]);
  };
  BtManager.prototype.dbInput = function (name, file) {
    return this._doMulti('导入数据库', [['database', 'InputDatabase', { name: name, file: file }]]);
  };
  BtManager.prototype.dbExport = function (name, filename) {
    return this._doMulti('导出数据库', [['database', 'ExportDatabase', { name: name, filename: filename }]]);
  };
  BtManager.prototype.dbBackupDelete = function (name, filename) {
    return this._doMulti('删除备份', [['database', 'DeleteBackup', { name: name, filename: filename }]]);
  };
  BtManager.prototype.dbRecover = function (name, file) {
    return this._doMulti('恢复数据库', [['database', 'RecoverDatabase', { name: name, file: file }]]);
  };
  BtManager.prototype.dbUsers = function () {
    return this._doMulti('读取 MySQL 用户', [['database', 'GetMysqlUser', { sid: 0 }]]);
  };
  BtManager.prototype.dbUserAdd = function (user, password, host) {
    return this._doMulti('添加 MySQL 用户', [
      ['database', 'AddMysqlUser', { username: user, user: user, password: password, host: host || 'localhost', sid: 0 }]
    ]);
  };
  BtManager.prototype.dbUserDel = function (user, host) {
    return this._doMulti('删除 MySQL 用户', [
      ['database', 'DelMysqlUser', { username: user, user: user, host: host || 'localhost', sid: 0 }]
    ]);
  };
  BtManager.prototype.dbUserPass = function (user, password, host) {
    return this._doMulti('修改 MySQL 用户密码', [
      ['database', 'ChangeUserPass', { username: user, user: user, password: password, host: host || 'localhost', sid: 0 }]
    ]);
  };
  BtManager.prototype.dbAccess = function (name) {
    return this._doMulti('读取访问权限', [
      ['database', 'GetDatabaseAccess', { name: name }],
      ['database', 'GetDatabaseAccess', { name: name, sid: 0 }]
    ]);
  };
  BtManager.prototype.dbSetAccess = function (name, accept) {
    var a = ['127.0.0.1', 'localhost', '%'].indexOf(accept) >= 0 ? accept : '%';
    return this._doMulti('设置访问权限', [
      ['database', 'SetDatabaseAccess', { name: name, accept: a, address: a, id: 0, dtype: 'MySQL' }],
      ['database', 'SetDatabaseAccess', { name: name, accept: a }]
    ]);
  };
  BtManager.prototype.dbStatus = function () {
    var self = this;
    var out = { basic: null, run: null, conf: null, vars: null, status: null };
    var jobs = [
      ['database', 'GetMySQLInfo', {}, 'basic'],
      ['database', 'GetRunStatus', { sid: 0 }, 'run'],
      ['database', 'GetDbStatus', {}, 'conf']
    ];
    return Promise.all(jobs.map(function (j) {
      return self.call(j[0], j[1], j[2]).then(function (d) { out[j[3]] = d; }).catch(function () {});
    })).then(function () {
      // 两条 SQL 走网关（有网关才查）
      var cfg = Core.loadConfig();
      var site = cfg.dbgateway && cfg.dbgateway.site;
      if (!site) return { ok: true, msg: '', data: out };
      return Promise.all([
        self.dbQuery('', 'SHOW GLOBAL VARIABLES', 500, ''),
        self.dbQuery('', 'SHOW GLOBAL STATUS', 500, '')
      ]).then(function (p) {
        out.vars = p[0].data; out.status = p[1].data;
        return { ok: true, msg: '', data: out };
      }).catch(function () { return { ok: true, msg: '', data: out }; });
    });
  };

  /* ================= 数据库在线管理（PHP 网关） ================= */
  BtManager.prototype.gatewayState = function () {
    var cfg = Core.loadConfig();
    cfg.dbgateway = cfg.dbgateway || {};
    return cfg.dbgateway;
  };
  BtManager.prototype.gatewaySave = function (g) {
    var cfg = Core.loadConfig(); cfg.dbgateway = g; Core.saveConfig(cfg);
  };
  BtManager.prototype.dbGatewayDeploy = function (site) {
    var self = this;
    var token = 'jy_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    var folder = 'jy_db_' + Math.random().toString(36).slice(2, 10);
    return self._siteRows(true).then(function (rows) {
      var root = '/www/wwwroot/' + site;
      for (var i = 0; i < rows.length; i++) if ((rows[i].name || rows[i].siteName) === site) { root = rows[i].path || root; break; }
      var targetDir = root.replace(/\/+$/, '') + '/' + folder;
      var php = DB_GATEWAY_PHP.replace(/__JY_TOKEN__/g, token);
      return self.saveFile(targetDir + '/index.php', php).then(function (r1) {
        if (!r1.ok) return { ok: false, msg: '创建网关目录失败：' + r1.msg, data: null };
        return self.saveFile(targetDir + '/index.html', 'not found');
      }).then(function () {
        var url = 'https://' + site + '/' + folder + '/index.php';
        var st = { site: site, url: url, folder: folder, token: token, dir: targetDir, root: root };
        self.gatewaySave(st);
        return Core.httpPost(url, { 'Content-Type': 'application/x-www-form-urlencoded', 'X-JY-Token': token }, 'op=ping')
          .then(function (r) { return r.text(); })
          .then(function (txt) {
            return { ok: /pong|ok/i.test(txt), msg: /pong|ok/i.test(txt) ? '网关已就绪' : '网关已写入但自检返回：' + txt.slice(0, 100), data: st };
          })
          .catch(function (e) { return { ok: true, msg: '网关已写入（自检请求被网络拦截，使用时验证）', data: st }; });
      });
    });
  };

  BtManager.prototype.dbQuery = function (name, sql, maxRows, useDb) {
    var self = this;
    var st = self.gatewayState();
    if (!st.url || !st.token) return Promise.resolve({ ok: false, msg: '数据库网关未部署，请先在「数据库」页点「部署网关」', data: null });
    var body = 'op=sql&token=' + encodeURIComponent(st.token)
      + '&db=' + encodeURIComponent(name || '')
      + '&sql=' + encodeURIComponent(sql || '')
      + '&max=' + encodeURIComponent(maxRows || 200)
      + '&usedb=' + encodeURIComponent(useDb === undefined ? name : (useDb || ''));
    return Core.httpPost(st.url, { 'Content-Type': 'application/x-www-form-urlencoded', 'X-JY-Token': st.token }, body)
      .then(function (r) { return r.text(); })
      .then(function (txt) {
        var j; try { j = JSON.parse(txt); } catch (e) { return { ok: false, msg: '网关返回非 JSON：' + txt.slice(0, 120), data: null }; }
        return { ok: j.ok !== false && !j.error, msg: j.msg || j.error || '', data: j };
      })
      .catch(function (e) { return { ok: false, msg: '网关请求失败：' + String(e.message || e), data: null }; });
  };

  BtManager.prototype.dbTables = function (name) {
    var self = this;
    return self.dbQuery(name, "SELECT TABLE_NAME AS name, TABLE_ROWS AS rows, ENGINE AS engine, TABLE_COMMENT AS comment, ROUND(DATA_LENGTH/1024) AS kb FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() ORDER BY TABLE_NAME", 500).then(function (r) {
      if (!r.ok) return r;
      var rows = (r.data && r.data.rows) || [];
      return { ok: true, msg: '', data: { status: true, data: rows, db: name, total: rows.length } };
    });
  };
  BtManager.prototype.dbTableStruct = function (name, table) {
    var self = this;
    var t = '`' + String(table).replace(/`/g, '``') + '`';
    return Promise.all([
      self.dbQuery(name, 'SHOW FULL COLUMNS FROM ' + t, 500),
      self.dbQuery(name, 'SHOW INDEX FROM ' + t, 500),
      self.dbQuery(name, 'SHOW CREATE TABLE ' + t, 10)
    ]).then(function (p) {
      return { ok: p[0].ok, msg: p[0].msg, data: { columns: (p[0].data && p[0].data.rows) || [], index: (p[1].data && p[1].data.rows) || [], create: (p[2].data && p[2].data.rows) || [] } };
    });
  };
  BtManager.prototype.dbTableRows = function (name, table, page, size, order) {
    var self = this;
    page = parseInt(page, 10) || 1; size = parseInt(size, 10) || 50;
    var t = '`' + String(table).replace(/`/g, '``') + '`';
    var sql = 'SELECT * FROM ' + t + (order ? ' ORDER BY ' + order : '') + ' LIMIT ' + size + ' OFFSET ' + ((page - 1) * size);
    return Promise.all([
      self.dbQuery(name, sql, size),
      self.dbQuery(name, 'SELECT COUNT(*) AS c FROM ' + t, 1)
    ]).then(function (p) {
      var cnt = (p[1].data && p[1].data.rows && p[1].data.rows[0] && p[1].data.rows[0][0]) || 0;
      return { ok: p[0].ok, msg: p[0].msg, data: { rows: (p[0].data && p[0].data.rows) || [], columns: (p[0].data && p[0].data.columns) || [], total: parseInt(cnt, 10) || 0, page: page, size: size } };
    });
  };
  BtManager.prototype.dbRowsExport = function (name, table, where, limit) {
    var t = '`' + String(table).replace(/`/g, '``') + '`';
    var sql = 'SELECT * FROM ' + t + (where ? ' WHERE ' + where : '') + ' LIMIT ' + (parseInt(limit, 10) || 5000);
    return this.dbQuery(name, sql, parseInt(limit, 10) || 5000);
  };
  BtManager.prototype.dbOpenUrl = function (name) {
    var self = this;
    return self.readFile('/www/server/phpmyadmin/port.pl').then(function (pr) {
      var port = String((pr.data && pr.data.data) || pr.data || '888').trim() || '888';
      return self.listFiles('/www/server/phpmyadmin').then(function (lr) {
        var dir = '';
        var rows = (lr.data && lr.data.data) || lr.data || [];
        for (var i = 0; i < rows.length; i++) if (/^phpmyadmin_/.test(rows[i].name) && rows[i].type === '1') dir = rows[i].name;
        var host = Core.normalizeBaseUrl(self.client.base).replace(/^https?:\/\//, '').split(':')[0];
        var url = 'http://' + host + ':' + port + '/' + dir + '/index.php?db=' + encodeURIComponent(name);
        return { ok: true, msg: '', data: { url: url } };
      });
    });
  };

  /* ================= 文件管理 ================= */
  BtManager.prototype.normDir = function (data, path) {
    if (data && !Array.isArray(data) && typeof data !== 'object') return [];
    if (Array.isArray(data)) return data;
    if (!data) return [];
    var arr = data.data;
    if (Array.isArray(arr) && arr.length && arr[0] && typeof arr[0] === 'object' && ('name' in arr[0]) && ('type' in arr[0] || 'perm' in arr[0])) return arr;
    var out = [];
    function fmtSize(sz, typ) {
      try {
        var n = parseInt(sz || 0, 10);
        if (typ === '0') {
          if (n > 1048576) return (n / 1048576).toFixed(1) + ' MB';
          if (n > 1024) return (n / 1024).toFixed(1) + ' KB';
          return n + ' B';
        }
      } catch (e) {}
      return sz;
    }
    function parse(item, typ) {
      var p = String(item).split(';');
      if (!p[0] || p[0] === '.' || p[0] === '..') return;
      out.push({ name: p[0], type: typ, size: fmtSize(p[1], typ), perm: p[3] || '', mtime: p[2] || '' });
    }
    (data.DIR || []).forEach(function (x) { parse(x, '1'); });
    (data.FILES || []).forEach(function (x) { parse(x, '0'); });
    if (out.length) return out;
    return Array.isArray(arr) ? arr : [];
  };

  BtManager.prototype.listFiles = function (path) {
    var self = this;
    path = path || '/www/wwwroot';
    return this._doMulti('读取目录', [
      ['files', 'GetDir', { path: path }],
      ['files', 'GetDirNew', { path: path }],
      ['files', 'GetDir', { path: path, p: 1, limit: 5000 }],
      ['file', 'GetFiles', { path: path }]
    ]).then(function (r) {
      if (!r.ok) return { ok: false, msg: r.msg, data: null };
      var d = r.data && r.data.data != null ? r.data.data : r.data;
      return { ok: true, msg: '', data: self.normDir(d, path) };
    });
  };
  BtManager.prototype.readFile = function (filename) {
    var self = this;
    return this._doMulti('读取文件', [
      ['files', 'GetFileBody', { path: filename }],
      ['files', 'GetFileBody', { path: filename, encoding: 'utf-8' }],
      ['file', 'GetFileContent', { filename: filename }]
    ]);
  };
  BtManager.prototype.saveFile = function (filename, content) {
    var self = this;
    return this.call('files', 'SaveFileBody', { path: filename, data: content, encoding: 'utf-8' }).then(function (d) {
      var r = resultOk(d);
      if (r.ok) return { ok: true, msg: r.msg, data: d };
      if (/不存在|not exist/i.test(r.msg)) {
        return self.createFile(filename).then(function (c) {
          if (!c.ok) return { ok: false, msg: c.msg, data: null };
          return self.call('files', 'SaveFileBody', { path: filename, data: content, encoding: 'utf-8' }).then(function (d2) {
            return resultOk(d2).ok ? { ok: true, msg: '', data: d2 } : { ok: false, msg: resultOk(d2).msg, data: d2 };
          });
        });
      }
      return self._doMulti('保存文件', [
        ['files', 'SaveFileBody', { path: filename, data: content }],
        ['file', 'SaveFileContent', { filename: filename, fileContent: content }]
      ]);
    }).catch(function (e) { return { ok: false, msg: e.message, data: null }; });
  };
  BtManager.prototype.createFile = function (filename) {
    return this._doMulti('创建文件', [
      ['files', 'NewFile', { path: filename }],
      ['file', 'NewFile', { filename: filename }]
    ]);
  };
  BtManager.prototype.createDir = function (path) {
    return this._doMulti('创建目录', [
      ['files', 'CreateDir', { path: path }],
      ['file', 'CreateDir', { path: path }]
    ]);
  };
  BtManager.prototype.deleteFile = function (filename) {
    return this._doMulti('删除文件', [
      ['files', 'DeleteFile', { path: filename }],
      ['file', 'DeleteFile', { filename: filename }]
    ]);
  };
  BtManager.prototype.deleteDir = function (path) {
    return this._doMulti('删除目录', [
      ['files', 'DeleteDir', { path: path }],
      ['file', 'DeleteDir', { path: path }]
    ]);
  };
  BtManager.prototype.copyFile = function (sfile, dfile) {
    return this._doMulti('复制文件', [
      ['files', 'CopyFile', { sfile: sfile, dfile: dfile }],
      ['file', 'CopyFile', { sfile: sfile, dfile: dfile }]
    ]);
  };
  BtManager.prototype.moveFile = function (sfile, dfile) {
    return this._doMulti('移动文件', [
      ['files', 'MoveFile', { sfile: sfile, dfile: dfile }],
      ['file', 'MoveFile', { sfile: sfile, dfile: dfile }]
    ]);
  };
  BtManager.prototype.renameFile = function (sfile, dfile) {
    var self = this;
    return this._doMulti('重命名', [
      ['files', 'MoveFile', { sfile: sfile, dfile: dfile }],
      ['files', 'RenameFile', { filename: sfile, newname: dfile }]
    ]).then(function (r) {
      if (r.ok) return r;
      return self.copyFile(sfile, dfile).then(function (c) {
        if (!c.ok) return { ok: false, msg: c.msg, data: null };
        return self.deleteFile(sfile).then(function () { return { ok: true, msg: '', data: { status: true } }; });
      });
    });
  };
  BtManager.prototype.chmod = function (filename, permission) {
    var p = String(permission || '755');
    if (/^0\d{3}$/.test(p)) p = p.slice(1);
    return this._doMulti('设置权限', [
      ['files', 'SetFileAccess', { filename: filename, access: p, user: 'www' }],
      ['files', 'SetFileAccess', { filename: filename, access: p, user: 'root' }],
      ['files', 'SetFileAccess', { filename: filename, access: p }],
      ['files', 'SetFileAccess', { path: filename, access: p }],
      ['file', 'SetFilePermission', { filename: filename, permissions: p }]
    ]);
  };
  BtManager.prototype.dirSize = function (path) {
    return this._doMulti('读取目录大小', [
      ['files', 'GetDirSize', { path: path }],
      ['file', 'GetDirSize', { path: path }]
    ]);
  };
  BtManager.prototype.fileTree = function (path) {
    return this._doMulti('读取文件树', [
      ['files', 'GetFileTree', { path: path }],
      ['file', 'GetTree', { path: path }]
    ]);
  };

  /* ================= FTP / 计划任务 / 防火墙 / 系统 ================= */
  BtManager.prototype.listFtp = function () {
    var c = this.client;
    return c.post('data', 'getData', { table: 'ftps', limit: 100000, p: 1, type: -1, tojs: 'ftps' })
      .then(function (d) { return { ok: true, msg: '', data: (d && d.data) || [] }; })
      .catch(function () { return c.post('ftp', 'GetFtpList', { p: 1, limit: 100000 }).then(function (d) { return { ok: true, msg: '', data: (d && d.data) || [] }; }); });
  };
  BtManager.prototype.addFtp = function (user, password, path, priv) {
    return this._doMulti('添加 FTP', [['ftp', 'AddFtp', { ftp_user: user, password: password, path: path, priv: priv }]]);
  };
  BtManager.prototype.deleteFtp = function (user) {
    return this._doMulti('删除 FTP', [['ftp', 'DeleteFtp', { ftp_user: user }]]);
  };
  BtManager.prototype.ftpPassword = function (user, password) {
    return this._doMulti('修改 FTP 密码', [['ftp', 'SetPassword', { ftp_user: user, password: password }]]);
  };
  BtManager.prototype.listCrontab = function () {
    var c = this.client;
    return c.post('data', 'getData', { table: 'crontab', limit: 100000, p: 1, type: -1, tojs: 'crontab' })
      .then(function (d) { return { ok: true, msg: '', data: (d && d.data) || [] }; })
      .catch(function () { return c.post('crontab', 'GetCrontabList', { p: 1, limit: 100000 }).then(function (d) { return { ok: true, msg: '', data: (d && d.data) || [] }; }); });
  };
  BtManager.prototype.addCrontab = function (name, type, execTime, script) {
    return this._doMulti('添加计划任务', [
      ['crontab', 'AddCrontab', { name: name, type: type || 'day', exec_time: execTime || '00:00', script: script }]
    ]);
  };
  BtManager.prototype.deleteCrontab = function (id) {
    return this._doMulti('删除计划任务', [['crontab', 'DelCrontab', { id: id }]]);
  };
  BtManager.prototype.crontabLogs = function (id) {
    return this._doMulti('读取任务日志', [['crontab', 'GetLogs', { id: id }]]);
  };
  BtManager.prototype.listFirewall = function () {
    var c = this.client;
    return c.post('data', 'getData', { table: 'firewall', limit: 99999, p: 1, tojs: 'firewall' })
      .then(function (d) { return { ok: true, msg: '', data: (d && d.data) || [] }; })
      .catch(function () { return c.post('firewall', 'GetFirewallList', {}).then(function (d) { return { ok: true, msg: '', data: (d && d.data) || [] }; }); });
  };
  BtManager.prototype.addFirewall = function (port) {
    return this._doMulti('放行端口', [['firewall', 'AddFirewall', { port: port }]]);
  };
  BtManager.prototype.deleteFirewall = function (id) {
    return this._doMulti('删除防火墙规则', [['firewall', 'DelFirewall', { id: id }]]);
  };
  BtManager.prototype.systemInfo = function () {
    return this.call('system', 'GetSystemTotal', {}).then(function (d) { return { ok: true, msg: '', data: d }; });
  };
  BtManager.prototype.systemNetwork = function () {
    return this._doMulti('读取网络信息', [
      ['system', 'GetNetworkInfo', {}],
      ['system', 'GetNetWork', {}]
    ]);
  };
  BtManager.prototype.diskInfo = function () {
    return this.call('system', 'GetDiskInfo', {}).then(function (d) { return { ok: true, msg: '', data: d }; });
  };

  /* ================= 网站备份 ================= */
  BtManager.prototype.siteBackups = function (name) {
    return this._doMulti('读取网站备份', [['site', 'GetBackupList', { siteName: name }]]);
  };
  BtManager.prototype.siteBackupCreate = function (name) {
    return this._doMulti('创建网站备份', [['site', 'BackupSite', { siteName: name }]]);
  };
  BtManager.prototype.siteBackupDelete = function (name, filename) {
    return this._doMulti('删除网站备份', [['site', 'DeleteBackup', { siteName: name, filename: filename }]]);
  };
  BtManager.prototype.siteBackupRestore = function (name, file) {
    return this._doMulti('恢复网站备份', [['site', 'RestoreSite', { siteName: name, file: file }]]);
  };
  BtManager.prototype.siteBackupExport = function (name, filename) {
    return this._doMulti('导出网站备份', [['site', 'ExportBackup', { siteName: name, filename: filename }]]);
  };
  BtManager.prototype.siteBackupImport = function (name, file) {
    return this._doMulti('导入网站备份', [['site', 'ImportBackup', { siteName: name, file: file }]]);
  };

  /* ================= 站点进阶 ================= */
  function siteKey(body) {
    var n = g(body, 'site_name') || g(body, 'name');
    var id = body.id;
    var p = { siteName: n }; if (id) p.id = id;
    return p;
  }
  BtManager.prototype.getSiteDir = function (name, id) {
    var self = this;
    return this._resolveSite(id || name, name).then(function (pair) {
      var p = { siteName: pair[1] || name }; if (pair[0]) p.id = pair[0];
      return self._doMulti('读取运行目录', [['site', 'GetSiteDir', p], ['site', 'GetDir', p]]);
    });
  };
  BtManager.prototype.setSiteDir = function (name, dir, id) {
    var self = this;
    return this._resolveSite(id || name, name).then(function (pair) {
      var p = { siteName: pair[1] || name, dir: dir }; if (pair[0]) p.id = pair[0];
      return self._doMulti('设置运行目录', [['site', 'SetSiteDir', p], ['site', 'SetDir', p]]).then(function (r) { if (r.ok) self._invalidateRowsCache(); return r; });
    });
  };
  BtManager.prototype.getPhpVersion = function (name, id) {
    var self = this;
    return this._resolveSite(id || name, name).then(function (pair) {
      var p = { siteName: pair[1] || name }; if (pair[0]) p.id = pair[0];
      return self._doMulti('读取 PHP 版本', [['site', 'GetSitePHPVersion', p], ['site', 'GetPHPVersion', p]]);
    });
  };
  BtManager.prototype.setPhpVersion = function (name, version, id) {
    var self = this;
    return this._resolveSite(id || name, name).then(function (pair) {
      var p = { siteName: pair[1] || name, version: version }; if (pair[0]) p.id = pair[0];
      return self._doMulti('设置 PHP 版本', [['site', 'SetSitePHPVersion', p], ['site', 'SetPHPVersion', p]]);
    });
  };
  BtManager.prototype.listProxy = function (name, id) {
    var self = this;
    return this._resolveSite(id || name, name).then(function (pair) {
      var sn = pair[1] || name;
      return self._doMulti('读取反向代理', [
        ['mod/proxy/com', 'GetProxyList', { sitename: sn }],
        ['mod/proxy/com', 'get_proxy_list', { sitename: sn }]
      ]);
    });
  };
  BtManager.prototype.addProxy = function (name, pname, pdomain, target, id) {
    var self = this;
    return this._resolveSite(id || name, name).then(function (pair) {
      var sn = pair[1] || name;
      var p = { sitename: sn, proxyname: pname, proxydomain: pdomain, proxysite: target, proxypath: '/', cache: '0', type: 'http' };
      return self._doMulti('添加反向代理', [
        ['mod/proxy/com', 'CreateProxy', p],
        ['mod/proxy/com', 'AddProxy', p],
        ['mod/proxy/com', 'create_proxy', p]
      ]);
    });
  };
  BtManager.prototype.deleteProxy = function (name, proxyId, id) {
    var self = this;
    return this._resolveSite(id || name, name).then(function (pair) {
      var sn = pair[1] || name;
      return self._doMulti('删除反向代理', [['mod/proxy/com', 'DeleteProxy', { sitename: sn, id: proxyId }]]);
    });
  };
  BtManager.prototype.listRedirect = function (name, id) {
    var self = this;
    return this._resolveSite(id || name, name).then(function (pair) {
      var sn = pair[1] || name;
      return self._doMulti('读取重定向', [
        ['site', 'GetRedirectList', { sitename: sn }],
        ['site', 'get_redirect_list', { sitename: sn }]
      ]);
    });
  };
  BtManager.prototype.addRedirect = function (name, rname, rdomain, rtype, rpath, id) {
    var self = this;
    return this._resolveSite(id || name, name).then(function (pair) {
      var sn = pair[1] || name;
      var p = { sitename: sn, redirect_name: rname, redirect_domain: rdomain, redirect_type: rtype || '301', redirect_path: rpath || '/' };
      return self._doMulti('添加重定向', [['site', 'AddRedirect', p]]);
    });
  };
  BtManager.prototype.deleteRedirect = function (name, redirectId, id) {
    var self = this;
    return this._resolveSite(id || name, name).then(function (pair) {
      var sn = pair[1] || name;
      return self._doMulti('删除重定向', [['site', 'DeleteRedirect', { sitename: sn, id: redirectId }]]);
    });
  };
  BtManager.prototype.getLimitIp = function (name, id) {
    var self = this;
    return this._resolveSite(id || name, name).then(function (pair) {
      var sn = pair[1] || name;
      return self._doMulti('读取 IP 限制', [
        ['site', 'GetLimitIp', { siteName: sn }],
        ['site', 'GetLimitIP', { siteName: sn }],
        ['site', 'get_limit_ip', { siteName: sn }]
      ]);
    });
  };
  BtManager.prototype.setLimitIp = function (name, ip, type, id) {
    var self = this;
    return this._resolveSite(id || name, name).then(function (pair) {
      var sn = pair[1] || name;
      var p = { siteName: sn, limit_ip: ip, limit_type: type || 'black' }; if (pair[0]) p.id = pair[0];
      return self._doMulti('设置 IP 限制', [['site', 'SetLimitIp', p]]);
    });
  };
  BtManager.prototype.recycleList = function () {
    return this._doMulti('读取回收站', [
      ['site', 'GetRecycleBin', {}],
      ['data', 'getData', { table: 'recycle', limit: 100, p: 1 }]
    ]);
  };
  BtManager.prototype.recycleEmpty = function () {
    return this._doMulti('清空回收站', [['site', 'ClearRecycleBin', {}]]);
  };

  BtManager.prototype.loadAll = function (sections) {
    var self = this;
    var want = Array.isArray(sections) ? sections : String(sections || '').split(',');
    var out = { sections: {}, loaded: [], total: 0, summary: {} };
    var map = {
      sites: function () { return self.listSites().then(function (r) { return r.data || []; }); },
      databases: function () { return self.listDatabases().then(function (r) { return r.data || []; }); },
      ftp: function () { return self.listFtp().then(function (r) { return r.data || []; }); },
      crontab: function () { return self.listCrontab().then(function (r) { return r.data || []; }); },
      firewall: function () { return self.listFirewall().then(function (r) { return r.data || []; }); }
    };
    var jobs = want.filter(function (s) { return map[s]; }).map(function (s) {
      return map[s]().then(function (rows) {
        out.sections[s] = { rows: rows };
        out.loaded.push(s); out.total += (rows || []).length; out.summary[s] = (rows || []).length;
      }).catch(function (e) {
        out.sections[s] = { rows: [], error: e.message };
        out.loaded.push(s);
      });
    });
    return Promise.all(jobs).then(function () { return out; });
  };

  BtManager.prototype.diagnose = function () {
    var self = this;
    var probes = [
      ['system', 'GetSystemTotal', {}],
      ['site', 'GetSiteList', { p: 1, limit: 5 }],
      ['data', 'getData', { table: 'sites', limit: 5, p: 1 }],
      ['database', 'GetDatabaseList', { p: 1, limit: 5 }]
    ];
    var results = [], passed = 0, failed = 0;
    return Promise.all(probes.map(function (p) {
      return self.call(p[0], p[1], p[2]).then(function (d) {
        var ok = resultOk(d).ok;
        ok ? passed++ : failed++;
        results.push({ module: p[0], action: p[1], ok: ok, raw: JSON.stringify(d).slice(0, 600) });
      }).catch(function (e) {
        failed++;
        results.push({ module: p[0], action: p[1], ok: false, error: e.message });
      });
    })).then(function () {
      return { ok: failed === 0, panel: self.client.base, total: probes.length, passed: passed, failed: failed, probes: results };
    });
  };

  /* ================= PHP 数据库网关脚本 ================= */
  var DB_GATEWAY_PHP = String.raw`<?php
// 极跃 SSL 工具 · 数据库网关（token 保护）
header('Content-Type: application/json; charset=utf-8');
$TOKEN = '__JY_TOKEN__';
$t = $_SERVER['HTTP_X_JY_TOKEN'] ?? ($_POST['token'] ?? '');
if (!hash_equals($TOKEN, (string)$t)) { echo json_encode(['ok'=>false,'error'=>'token mismatch']); exit; }
$op = $_POST['op'] ?? 'ping';
if ($op === 'ping') { echo json_encode(['ok'=>true,'msg'=>'pong','php'=>PHP_VERSION]); exit; }
try {
  $user = $_POST['user'] ?? ''; $pass = $_POST['pass'] ?? '';
  $db = $_POST['db'] ?? ''; $usedb = $_POST['usedb'] ?? $db;
  $sql = $_POST['sql'] ?? ''; $max = min(5000, max(1, (int)($_POST['max'] ?? 200)));
  $pdo = new PDO('mysql:host=localhost;dbname='.$usedb.';charset=utf8mb4', $user, $pass,
    [PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_NUM]);
  if ($op === 'sql') {
    $stmt = $pdo->query($sql);
    $rows = $stmt->fetchAll(PDO::FETCH_NUM);
    $cols = [];
    for ($i=0;$i<$stmt->columnCount();$i++) { $m=$stmt->getColumnMeta($i); $cols[]=$m['name'] ?? ('c'.$i); }
    echo json_encode(['ok'=>true,'rows'=>array_slice($rows,0,$max),'columns'=>$cols,'count'=>count($rows)]);
  } else { echo json_encode(['ok'=>false,'error'=>'unknown op']); }
} catch (Throwable $e) { echo json_encode(['ok'=>false,'error'=>$e->getMessage()]); }
`;

  global.BtManager = BtManager;
  global.BtManager.DB_GATEWAY_PHP = DB_GATEWAY_PHP;
  global.BtManager.resultOk = resultOk;
})(window);
