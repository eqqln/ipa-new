/* ============================================================
 * bt-api.js  —  本地 API 路由桥接层
 * 覆盖 webui.html 中所有 api(path, body) 调用，接到 JS 后端，
 * 等价替代 Python 的 Handler.do_GET / do_POST 路由，免去 iOS 内嵌 HTTP 服务。
 * ============================================================ */
(function (global) {
  'use strict';
  var Core = global.BtCore;
  var Manager = global.BtManager;

  var STATE = {
    busy: false, task: '', lastResult: '', progress: 0,
    records: [], logs: [], manager: null, client: null,
    sites: [], tasks: global.__JY_TASKS__ || (global.__JY_TASKS__ = [])
  };
  global.JY_STATE = STATE;

  function log(lv, msg) {
    var line = '[' + new Date().toLocaleTimeString('zh-CN') + '] [' + lv + '] ' + msg;
    STATE.logs.push(line);
    if (STATE.logs.length > 2000) STATE.logs.shift();
    if (global.JY_LOG_HOOK) global.JY_LOG_HOOK(lv, msg);
  }
  global.JY_LOG = log;

  function getClient(body) {
    var cfg = Core.loadConfig();
    var url = (body && body.url) || cfg.url;
    var key = (body && body.key) || cfg.key;
    var cookie = (body && body.cookie) || cfg.cookie;
    if (!url) throw new Core.BtError('请先到「连接设置」填写面板地址');
    return new Core.BtClient(url, key, cookie, 30);
  }
  function getManager(body) {
    var client = getClient(body);
    STATE.client = client;
    STATE.manager = new Manager(client);
    return STATE.manager;
  }

  /* ---------- quick op 分派（95 个 op） ---------- */
  function dispatchQuick(mgr, op, body) {
    var B = body || {};
    function S(k, d) { return g(B, k, d); }
    function g(b, k, d) { var v = b[k]; return (v == null || v === '') ? (d == null ? '' : d) : String(v); }
    function gi(k, d) { var v = parseInt(B[k], 10); return isNaN(v) ? d : v; }
    function gb(k, d) { var v = B[k]; return v == null ? !!d : (v === true || v === 1 || v === '1' || v === 'true'); }
    var P = Manager.prototype;

    // 站点
    if (op === 'list_sites') return mgr.listSites().then(ok3('读取站点'));
    if (op === 'site_by_name') return mgr.siteByName(S('name'));
    if (op === 'create_site') return mgr.createSite(B);
    if (op === 'delete_site') return mgr.deleteSite(B.id, S('path'), gb('backup'));
    if (op === 'site_status') return mgr.setSiteStatus(B.id, gi('status', 1));
    if (op === 'site_info') return mgr.getSite(B.id, S('site_name') || S('name'));
    if (op === 'save_site') return mgr.saveSite(B.id, B);
    if (op === 'site_domains') return mgr.siteDomains(B.id, S('site_name') || S('name')).then(function (r) { return { ok: r.ok, msg: r.msg, data: r.data }; });
    if (op === 'add_domain') return mgr.addDomain(B.id, S('domains'), S('webname'));
    if (op === 'delete_domain') return mgr.deleteDomain(B.id, S('domain'));
    if (op === 'site_ssl') return mgr.siteSsl(S('site_name') || S('name'), B.id || B.sid);
    if (op === 'set_site_ssl') return mgr.setSiteSsl(S('site_name'), S('key'), S('cert'), B.id || B.sid || S('sid'));
    if (op === 'rewrite_list') return mgr.rewriteList().then(ok3('伪静态列表'));
    if (op === 'get_rewrite') return mgr.getRewrite(S('site_name'));
    if (op === 'set_rewrite') return mgr.setRewrite(S('site_name'), S('rewrite'));
    if (op === 'site_logs') return mgr.siteLogs(S('site_name'));

    // 数据库
    if (op === 'list_databases') return mgr.listDatabases();
    if (op === 'create_database') return mgr.createDatabase(S('name'), S('password'), S('address', 'localhost'), S('priv'));
    if (op === 'delete_database') return mgr.deleteDatabase(S('name'));
    if (op === 'db_password') return mgr.dbPassword(S('name'), S('password'));
    if (op === 'db_priv') return mgr.dbPriv(S('name'), S('priv'));
    if (op === 'db_info') return mgr.dbInfo(S('name'));
    if (op === 'backup_database') return mgr.backupDatabase(S('name'));
    if (op === 'db_backups') return mgr.dbBackups(S('name'));
    if (op === 'repair_database') return mgr.repairDatabase(S('name'));
    if (op === 'db_input') return mgr.dbInput(S('name'), S('file'));
    if (op === 'db_export') return mgr.dbExport(S('name'), S('filename'));
    if (op === 'db_backup_delete') return mgr.dbBackupDelete(S('name'), S('filename'));
    if (op === 'db_recover') return mgr.dbRecover(S('name'), S('file'));
    if (op === 'db_tables') return mgr.dbTables(S('name'));
    if (op === 'db_table_struct') return mgr.dbTableStruct(S('name'), S('table'));
    if (op === 'db_table_rows') return mgr.dbTableRows(S('name'), S('table'), S('page', 1), S('size', 50), S('order'));
    if (op === 'db_sql') return mgr.dbQuery(S('name'), S('sql'), S('max', 200));
    if (op === 'db_status') return mgr.dbStatus();
    if (op === 'db_users') return mgr.dbUsers();
    if (op === 'db_user_add') return mgr.dbUserAdd(S('user'), S('password'), S('host', 'localhost'));
    if (op === 'db_user_del') return mgr.dbUserDel(S('user'), S('host', 'localhost'));
    if (op === 'db_user_pass') return mgr.dbUserPass(S('user'), S('password'), S('host', 'localhost'));
    if (op === 'db_access') return mgr.dbAccess(S('name'));
    if (op === 'db_set_access') return mgr.dbSetAccess(S('name'), S('accept'));
    if (op === 'db_open_url') return mgr.dbOpenUrl(S('name'));
    if (op === 'db_gateway') return mgr.dbGatewayDeploy(S('site'));
    if (op === 'db_rows_export') return mgr.dbRowsExport(S('name'), S('table'), S('where'), S('limit', 5000));

    // 网站备份
    if (op === 'site_backups') return mgr.siteBackups(S('site_name'));
    if (op === 'site_backup_create') return mgr.siteBackupCreate(S('site_name'));
    if (op === 'site_backup_delete') return mgr.siteBackupDelete(S('site_name'), S('filename'));
    if (op === 'site_backup_restore') return mgr.siteBackupRestore(S('site_name'), S('file'));
    if (op === 'site_backup_export') return mgr.siteBackupExport(S('site_name'), S('filename'));
    if (op === 'site_backup_import') return mgr.siteBackupImport(S('site_name'), S('file'));

    // 文件
    if (op === 'list_files') return mgr.listFiles(S('path', '/www/wwwroot'));
    if (op === 'read_file') return mgr.readFile(S('filename'));
    if (op === 'save_file') return mgr.saveFile(S('filename'), S('content'));
    if (op === 'create_file') return mgr.createFile(S('filename'));
    if (op === 'create_dir') return mgr.createDir(S('path'));
    if (op === 'delete_file') return mgr.deleteFile(S('filename'));
    if (op === 'delete_dir') return mgr.deleteDir(S('path'));
    if (op === 'copy_file') return mgr.copyFile(S('sfile'), S('dfile'));
    if (op === 'move_file') return mgr.moveFile(S('sfile'), S('dfile'));
    if (op === 'rename_file') return mgr.renameFile(S('sfile'), S('dfile'));
    if (op === 'chmod') return mgr.chmod(S('filename'), S('permission', '755'));
    if (op === 'dir_size') return mgr.dirSize(S('path'));
    if (op === 'file_tree') return mgr.fileTree(S('path'));

    // FTP / 计划任务 / 防火墙 / 系统
    if (op === 'list_ftp') return mgr.listFtp().then(ok3('FTP 列表'));
    if (op === 'add_ftp') return mgr.addFtp(S('ftp_user'), S('password'), S('path'), S('priv'));
    if (op === 'delete_ftp') return mgr.deleteFtp(S('ftp_user'));
    if (op === 'ftp_password') return mgr.ftpPassword(S('ftp_user'), S('password'));
    if (op === 'list_crontab') return mgr.listCrontab().then(ok3('任务列表'));
    if (op === 'add_crontab') return mgr.addCrontab(S('name'), S('type', 'day'), S('exec_time', '00:00'), S('script'));
    if (op === 'delete_crontab') return mgr.deleteCrontab(B.id);
    if (op === 'crontab_logs') return mgr.crontabLogs(B.id);
    if (op === 'list_firewall') return mgr.listFirewall().then(ok3('防火墙列表'));
    if (op === 'add_firewall') return mgr.addFirewall(S('port'));
    if (op === 'delete_firewall') return mgr.deleteFirewall(B.id);
    if (op === 'system_info') return mgr.systemInfo();
    if (op === 'system_network') return mgr.systemNetwork();
    if (op === 'disk_info') return mgr.diskInfo();

    // 站点进阶 / SSL
    if (op === 'get_site_dir') return mgr.getSiteDir(S('site_name') || S('name'), B.id);
    if (op === 'set_site_dir') return mgr.setSiteDir(S('site_name') || S('name'), S('dir') || S('run_dir') || '/', B.id);
    if (op === 'get_php_version') return mgr.getPhpVersion(S('site_name') || S('name'), B.id);
    if (op === 'set_php_version') return mgr.setPhpVersion(S('site_name') || S('name'), S('version'), B.id);
    if (op === 'list_proxy') return mgr.listProxy(S('site_name') || S('name'), B.id);
    if (op === 'add_proxy') return mgr.addProxy(S('site_name') || S('name'), S('proxy_name'), S('proxy_domain'), S('target_url'), B.id);
    if (op === 'delete_proxy') return mgr.deleteProxy(S('site_name') || S('name'), B.proxy_id != null ? B.proxy_id : S('id'), B.id);
    if (op === 'list_redirect') return mgr.listRedirect(S('site_name') || S('name'), B.id);
    if (op === 'add_redirect') return mgr.addRedirect(S('site_name') || S('name'), S('redirect_name'), S('redirect_domain'), S('redirect_type') || '301', S('redirect_path') || '/', B.id);
    if (op === 'delete_redirect') return mgr.deleteRedirect(S('site_name') || S('name'), B.redirect_id, B.id);
    if (op === 'get_limit_ip') return mgr.getLimitIp(S('site_name') || S('name'), B.id);
    if (op === 'set_limit_ip') return mgr.setLimitIp(S('site_name') || S('name'), S('limit_ip'), S('limit_type') || 'black', B.id);
    if (op === 'recycle_list') return mgr.recycleList().then(ok3('回收站'));
    if (op === 'recycle_empty') return mgr.recycleEmpty();
    if (op === 'set_force_https') return mgr.setForceHttps(S('site_name') || S('name'), gb('on', true), B.id);
    if (op === 'ssl_download' || op === 'ssl_export') return mgr.siteSslBundle(S('site_name') || S('name'), B.id);
    if (op === 'ssl_zip') return apiSslZip(mgr, S('site_name') || S('name'), B.id);
    if (op === 'ssl_renew_site') return apiSslRenewSite(mgr, B);

    return Promise.resolve({ ok: false, msg: '未知操作: ' + op, data: null });

    function ok3(label) { return function (r) { return { ok: r.ok !== false, msg: r.msg || label, data: r.data != null ? r.data : r }; }; }
  }

  function apiSslZip(mgr, name, sid) {
    return mgr.siteSslBundle(name, sid).then(function (r) {
      if (!r.ok) return r;
      var d = r.data || {};
      var note = '证书文件\n站点：' + name + '\n颁发者：' + (d.issuer || '-') + '\n到期：' + (d.notAfter || '-');
      var files = {};
      files[(d.filename || name) + '/fullchain.pem'] = d.cert || '';
      files[(d.filename || name) + '/privkey.pem'] = d.key || '';
      files[(d.filename || name) + '/说明.txt'] = note;
      return buildZip(files).then(function (blob) {
        return { ok: true, msg: '证书打包成功', data: { filename: (d.filename || name) + '.zip', blob: blob, size: blob.size } };
      });
    });
  }

  // 极简 ZIP（store，无压缩）—— 用 JS 生成合法 zip，供前端下载
  function buildZip(files) {
    var enc = new TextEncoder();
    var parts = [], central = [], offset = 0;
    function crc32(buf) {
      var c, crc = 0xffffffff;
      for (var i = 0; i < buf.length; i++) {
        c = (crc ^ buf[i]) & 0xff;
        for (var k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
        crc = (crc >>> 8) ^ c;
      }
      return (crc ^ 0xffffffff) >>> 0;
    }
    Object.keys(files).forEach(function (path) {
      var nameB = enc.encode(path), dataB = enc.encode(files[path] || '');
      var crc = crc32(dataB);
      var local = new Uint8Array(30 + nameB.length + dataB.length), lv = new DataView(local.buffer);
      lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0, true);
      lv.setUint16(8, 0, true); lv.setUint16(10, 0, true); lv.setUint16(12, 0, true);
      lv.setUint32(14, crc, true); lv.setUint32(18, dataB.length, true); lv.setUint32(22, dataB.length, true);
      lv.setUint16(26, nameB.length, true); lv.setUint16(28, 0, true);
      local.set(nameB, 30); local.set(dataB, 30 + nameB.length);
      parts.push(local);
      var cen = new Uint8Array(46 + nameB.length), cv = new DataView(cen.buffer);
      cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
      cv.setUint16(8, 0, true); cv.setUint16(10, 0, true); cv.setUint16(12, 0, true); cv.setUint16(14, 0, true);
      cv.setUint32(16, crc, true); cv.setUint32(20, dataB.length, true); cv.setUint32(24, dataB.length, true);
      cv.setUint16(28, nameB.length, true); cv.setUint16(30, 0, true); cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true); cv.setUint16(36, 0, true); cv.setUint32(38, 0, true); cv.setUint32(42, offset, true);
      cen.set(nameB, 46); central.push(cen);
      offset += local.length;
    });
    var cenSize = central.reduce(function (a, x) { return a + x.length; }, 0);
    var end = new Uint8Array(22), ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true); ev.setUint16(4, 0, true); ev.setUint16(6, 0, true);
    ev.setUint16(8, central.length, true); ev.setUint16(10, central.length, true);
    ev.setUint32(12, cenSize, true); ev.setUint32(16, offset, true); ev.setUint16(20, 0, true);
    var all = parts.concat(central); all.push(end);
    return Promise.resolve(new Blob(all, { type: 'application/zip' }));
  }
  global.JY_buildZip = buildZip;

  function apiSslRenewSite(mgr, body) {
    var name = String(body.site_name || body.name || '');
    if (!name) return Promise.resolve({ ok: false, msg: '缺少 site_name', data: null });
    var issuer = global.JY_AcmeIssuer ? new global.JY_AcmeIssuer(mgr) : null;
    if (!issuer) return Promise.resolve({ ok: false, msg: 'ACME 引擎未加载', data: null });
    return issuer.apply([name], String(body.challenge || 'http-01'), name, true, String(body.email || ''), {
      offline: !!body.offline, skip_precheck: !!body.skip_precheck
    });
  }

  /* ---------- 主路由 ---------- */
  function route(path, body) {
    var B = body || {};
    var p = path.split('?')[0];

    // 只读
    if (p === '/api/ping') return P({ ok: true, version: Core.VERSION });
    if (p === '/api/status') return P({ ok: true, busy: STATE.busy, task: STATE.task, progress: STATE.progress, last_result: STATE.lastResult });
    if (p === '/api/sites') return P({ ok: true, sites: STATE.records });
    if (p === '/api/logs') return P({ ok: true, lines: STATE.logs, next: STATE.logs.length });
    if (p === '/api/config' && B.url == null) return P({ ok: true, config: Core.loadConfig() });
    if (p === '/api/profiles' && !B.action) return P({ ok: true, profiles: Core.loadConfig().profiles || [] });
    if (p === '/api/tasks') return P({ ok: true, tasks: STATE.tasks });
    if (p === '/api/mgr/capabilities') return P({ ok: true, modules: [], dangerous: [] });
    if (p === '/api/ssl/providers') return P({ ok: true, providers: ['letsencrypt', 'zerossl'], current: Core.loadConfig().acme.provider, staging: Core.loadConfig().acme.staging });
    if (p === '/api/ssl/jobs') return P({ ok: true, msg: '', jobs: STATE.manager && STATE.manager._sslJobs ? STATE.manager._sslJobs.slice() : (global.__JY_SSL_JOBS__ || []) });
    if (p === '/api/ssl/job') {
      // 前端把任务 id 拼在 query string（/api/ssl/job?id=xxx），也能兼容 body
      var qm = /[?&]id=([^&]+)/.exec(path);
      var jid = B.id;
      if ((jid == null || jid === '') && qm) {
        try { jid = decodeURIComponent(qm[1]); } catch (e) { jid = qm[1]; }
      }
      var jobs = global.__JY_SSL_JOBS__ || [];
      var hit = jobs.filter(function (j) { return String(j.id) === String(jid); })[0];
      return P(hit ? { ok: true, msg: '', job: hit } : { ok: false, msg: '任务不存在', job: null });
    }

    // 配置 / 档案
    if (p === '/api/config' && B.url != null) return saveConfig(B);
    if (p === '/api/profiles' && B.action) return profiles(B);
    if (p === '/api/profiles/probe') return probeProfiles(B);
    if (p === '/api/profiles/sites') return profileSites(B);
    if (p === '/api/test') return testConnection(B);

    // 站点扫描 / 续期 / 规则 / 任务
    if (p === '/api/scan') return scan(B);
    if (p === '/api/renew') return renew(B);
    if (p === '/api/rules') return rules(B);
    if (p === '/api/task/save') return taskSave(B);
    if (p === '/api/task/resume') return taskResume(B);
    if (p === '/api/task/delete') return taskDelete(B);

    // 管理
    if (p === '/api/mgr/call') return mgrCall(B);
    if (p === '/api/mgr/quick') return mgrQuick(B);
    if (p === '/api/mgr/batch') return mgrBatch(B);
    if (p === '/api/mgr/load_all') return mgrLoadAll(B);
    if (p === '/api/mgr/diagnose') return mgrDiagnose(B);

    // SSL
    if (p === '/api/ssl/configure') return sslConfigure(B);
    if (p === '/api/ssl/apply') return sslApply(B);

    // 跨机同步
    if (p === '/api/remote/get') return remoteGet(B);
    if (p === '/api/remote/set') return remoteSet(B);
    if (p === '/api/remote/test') return remoteTest(B);

    // 打开 URL / 下载
    if (p === '/api/open_url') return openUrl(B);

    return P({ ok: false, msg: '未知路由: ' + p });
    function P(o) { return Promise.resolve(o); }
  }
  global.JY_route = route;

  /* ---------- 路由实现 ---------- */
  function saveConfig(B) {
    var cfg = Core.loadConfig();
    ['url', 'key', 'cookie'].forEach(function (k) { if (B[k] != null) cfg[k] = String(B[k]); });
    ['days', 'workers'].forEach(function (k) { if (B[k] != null) cfg[k] = parseInt(B[k], 10); });
    ['deploy', 'verify', 'include_expired', 'only_acme'].forEach(function (k) { if (B[k] != null) cfg[k] = !!B[k]; });
    Core.saveConfig(cfg);
    return Promise.resolve({ ok: true, msg: '配置已保存' });
  }
  function profiles(B) {
    var cfg = Core.loadConfig(), act = String(B.action || '');
    var list = cfg.profiles || [];
    if (act === 'list') return Promise.resolve({ ok: true, msg: '', profiles: list });
    if (act === 'save') {
      var p = B.profile || { id: B.id, name: B.pname, url: B.url, key: B.key, cookie: B.cookie };
      p.id = p.id || ('p' + Date.now());
      var idx = -1;
      for (var i = 0; i < list.length; i++) if (String(list[i].id) === String(p.id)) idx = i;
      if (idx >= 0) list[idx] = Object.assign({}, list[idx], p); else list.push(p);
      cfg.profiles = list; Core.saveConfig(cfg);
      return Promise.resolve({ ok: true, msg: '档案已保存', profiles: list });
    }
    if (act === 'delete') {
      cfg.profiles = list.filter(function (x) { return String(x.id) !== String(B.id); });
      Core.saveConfig(cfg);
      return Promise.resolve({ ok: true, msg: '档案已删除', profiles: cfg.profiles });
    }
    if (act === 'activate') {
      list.forEach(function (x) { x.active = String(x.id) === String(B.id); });
      var hit = list.filter(function (x) { return x.active; })[0];
      if (hit) { cfg.url = hit.url; cfg.key = hit.key; cfg.cookie = hit.cookie || ''; }
      cfg.profiles = list; Core.saveConfig(cfg);
      return Promise.resolve({ ok: true, msg: '已切换面板', profiles: list });
    }
    if (act === 'bulk') {
      var text = String(B.text || ''), added = 0;
      text.split(/\r?\n/).forEach(function (line) {
        line = line.trim(); if (!line) return;
        var parts = line.split(/[\s,，|]+/);
        if (parts.length >= 2 && /^https?:\/\//.test(parts[0])) {
          list.push({ id: 'p' + Date.now() + '_' + added, name: parts[0], url: parts[0], key: parts[1], cookie: parts[2] || '' });
          added++;
        }
      });
      cfg.profiles = list; Core.saveConfig(cfg);
      return Promise.resolve({ ok: true, msg: '批量导入 ' + added + ' 个面板', profiles: list });
    }
    return Promise.resolve({ ok: false, msg: '未知档案操作', profiles: list });
  }
  function probeProfiles(B) {
    var list = Core.loadConfig().profiles || [], ids = B.ids || [];
    function check(p) {
      var c = new Core.BtClient(p.url, p.key, p.cookie, 12);
      return c.testConnection().then(function (r) {
        return c.getSites().then(function (rows) { return { id: p.id, ok: true, name: p.name, sites: rows.length }; })
          .catch(function () { return { id: p.id, ok: true, name: p.name, sites: 0 }; });
      }).catch(function (e) { return { id: p.id, ok: false, name: p.name, error: e.message }; });
    }
    var targets = list.filter(function (p) { return !ids.length || ids.indexOf(p.id) >= 0; });
    return Promise.all(targets.slice(0, 8).map(check)).then(function (results) {
      return { ok: true, results: results, online: results.filter(function (r) { return r.ok; }).length, total: results.length };
    });
  }
  function profileSites(B) {
    var cfg = Core.loadConfig();
    var p = (cfg.profiles || []).filter(function (x) { return String(x.id) === String(B.id); })[0];
    if (!p) return Promise.resolve({ ok: false, msg: '档案不存在' });
    var c = new Core.BtClient(p.url, p.key, p.cookie, 20);
    return c.getSites().then(function (rows) {
      STATE.records = rows;
      var days = parseInt(B.days, 10) || cfg.days || 30;
      var renewable = rows.filter(function (r) { return isRenewable(r, days, cfg.include_expired, cfg.only_acme); });
      return { ok: true, profile: p, sites: rows, count: rows.length, renewable: renewable.length, days: days };
    }).catch(function (e) { return { ok: false, msg: e.message }; });
  }
  function testConnection(B) {
    var c = getClient(B);
    return c.testConnection().then(function (r) {
      return { ok: true, msg: r.msg, base: c.base };
    }).catch(function (e) {
      var fix = '';
      if (/404/.test(e.message)) fix = '检查端口与安全入口是否正确';
      else if (/401|403/.test(e.message)) fix = '检查 API 密钥与 IP 白名单';
      return Promise.resolve({ ok: false, msg: e.message, fix: fix, base: c.base });
    });
  }

  function isRenewable(r, days, includeExpired, onlyAcme) {
    var ssl = r.ssl || {};
    var end = ssl.endtime || ssl.notAfter || r.endtime;
    if (!end) return false;
    var left;
    if (/^\d+$/.test(String(end))) left = parseInt(end, 10);
    else { var d = new Date(String(end).slice(0, 10)); left = isNaN(d.getTime()) ? 9999 : Math.ceil((d.getTime() - Date.now()) / 86400000); }
    if (!includeExpired && left < 0) return false;
    if (onlyAcme && !(/acme|letsencrypt|zerossl/i.test(String(ssl.issuer_O || ssl.issuer || '')))) return false;
    return left <= days;
  }

  function scan(B) {
    STATE.busy = true; STATE.task = '扫描站点'; STATE.progress = 0; STATE.lastResult = '扫描已开始';
    var c = getClient(B);
    return c.getSites().then(function (rows) {
      var cfg = Core.loadConfig();
      var days = parseInt(B.days, 10) || cfg.days || 30;
      STATE.records = rows;
      var renewable = rows.filter(function (r) { return isRenewable(r, days, B.include_expired, B.only_acme); });
      STATE.busy = false; STATE.progress = 100; STATE.lastResult = '扫描完成：共 ' + rows.length + ' 站，' + renewable.length + ' 个可续期';
      return { ok: true, msg: STATE.lastResult, sites: rows, renewable: renewable.length, total: rows.length };
    }).catch(function (e) {
      STATE.busy = false; STATE.lastResult = '扫描失败：' + e.message;
      return { ok: false, msg: e.message };
    });
  }
  function rules(B) {
    var cfg = Core.loadConfig();
    var days = parseInt(B.days, 10) || cfg.days || 30;
    var renewable = STATE.records.filter(function (r) { return isRenewable(r, days, B.include_expired, B.only_acme); });
    return Promise.resolve({ ok: true, sites: STATE.records, renewable: renewable.length, days: days, count: renewable.length });
  }
  function renew(B) {
    var names = B.names || [];
    if (!names.length) return Promise.resolve({ ok: false, msg: '没有选中要续期的站点' });
    var cfg = Core.loadConfig();
    var task = { id: 'T' + Date.now(), names: names, created: Date.now(), done: [], status: 'running' };
    STATE.tasks.unshift(task);
    STATE.busy = true; STATE.task = '批量续期'; STATE.progress = 0;
    var mgr = getManager(B);
    var issuer = global.JY_AcmeIssuer ? new global.JY_AcmeIssuer(mgr) : null;
    var i = 0, okCount = 0, failCount = 0;
    function next() {
      if (i >= names.length) {
        task.status = 'done'; STATE.busy = false; STATE.progress = 100;
        STATE.lastResult = '续期完成：成功 ' + okCount + '，失败 ' + failCount;
        return Promise.resolve({ ok: true, msg: STATE.lastResult, count: okCount });
      }
      var nm = names[i++];
      var p = issuer ? issuer.apply([nm], 'http-01', nm, !!cfg.deploy, cfg.email || '', { offline: !!B.offline }) : Promise.resolve({ ok: false, msg: 'ACME 引擎未加载' });
      return p.then(function (r) {
        r.ok ? okCount++ : failCount++;
        task.done.push({ name: nm, ok: r.ok, msg: r.msg });
        STATE.progress = Math.round(i / names.length * 100);
        return next();
      });
    }
    return next();
  }
  function taskSave(B) {
    var task = { id: 'T' + Date.now(), names: B.names || [], created: Date.now(), done: [], status: 'saved', days: B.days };
    STATE.tasks.unshift(task);
    return Promise.resolve({ ok: true, task_id: task.id, count: task.names.length, running: false, msg: '任务已保存' });
  }
  function taskResume(B) {
    var task = STATE.tasks.filter(function (t) { return String(t.id) === String(B.task_id); })[0];
    if (!task) return Promise.resolve({ ok: false, msg: '任务不存在' });
    return renew({ names: task.names.filter(function (n) { return !task.done.some(function (d) { return d.name === n && d.ok; }); }), key: B.key, cookie: B.cookie });
  }
  function taskDelete(B) {
    STATE.tasks = STATE.tasks.filter(function (t) { return String(t.id) !== String(B.task_id); });
    return Promise.resolve({ ok: true, msg: '任务已删除' });
  }

  function mgrCall(B) {
    var mgr = getManager(B);
    return mgr.call(B.module, B.action, B.params || {}).then(function (d) {
      var r = Manager.resultOk(d);
      return { ok: r.ok, msg: r.msg, data: d, module: B.module, action: B.action };
    }).catch(function (e) { return { ok: false, msg: e.message, data: null }; });
  }
  function mgrQuick(B) {
    var mgr = getManager(B);
    var op = String(B.op || '');
    return Promise.resolve(dispatchQuick(mgr, op, B)).then(function (r) {
      return { ok: !!r.ok, msg: r.msg || '', data: r.data != null ? r.data : null, op: op };
    }).catch(function (e) {
      return { ok: false, msg: e.message || String(e), data: null, op: op };
    });
  }
  function mgrBatch(B) {
    var ops = B.ops || [], out = [], okCount = 0;
    var i = 0;
    function next() {
      if (i >= ops.length) return Promise.resolve({ ok: true, results: out, total: ops.length, succeeded: okCount });
      var sub = ops[i++]; sub.confirm = true;
      return mgrQuick(sub).then(function (r) {
        out.push(r); if (r.ok) okCount++;
        if (!r.ok && B.stop_on_error) return Promise.resolve({ ok: false, results: out, total: ops.length, succeeded: okCount });
        return next();
      });
    }
    return next();
  }
  function mgrLoadAll(B) {
    var mgr = getManager(B);
    return mgr.loadAll(B.sections).then(function (data) {
      try { localStorage.setItem('jy_mgr_cache_' + Core.normalizeBaseUrl(mgr.client.base), JSON.stringify({ data: data, ts: Date.now() })); } catch (e) {}
      return { ok: true, msg: '', data: data, cached: false, ts: Date.now() };
    }).catch(function (e) { return { ok: false, msg: e.message, data: null }; });
  }
  function mgrDiagnose(B) {
    var mgr = getManager(B);
    // 原生 HTTP 桥状态：决定能否绕过 WKWebView 的 CORS 直连任意面板
    var C = global.Capacitor;
    var hasNative = !!(Core.capHttp && Core.capHttp());
    var platform = (C && C.getPlatform) ? C.getPlatform() : 'web';
    var bridge = {
      capacitor: !!C,
      platform: platform,
      nativeHttp: hasNative,
      hint: hasNative ? '原生通道正常（无 CORS）' : '未走原生通道，WebView fetch 会被 CORS 拦截'
    };
    return mgr.diagnose().then(function (d) {
      if (d && typeof d === 'object') d.bridge = bridge;
      var baseInfo = {
        input: (B && B.url) || '',
        effective: mgr.client.base,
        note: mgr.client._baseNote || ''
      };
      return { ok: d.ok, msg: '诊断完成', data: d, bridge: bridge, base: baseInfo };
    }).catch(function (e) { return { ok: false, msg: e.message, bridge: bridge }; });
  }

  function sslConfigure(B) {
    var cfg = Core.loadConfig();
    if (B.provider) cfg.acme.provider = B.provider;
    if (B.staging != null) cfg.acme.staging = !!B.staging;
    if (B.http_port) cfg.acme.http_port = parseInt(B.http_port, 10);
    Core.saveConfig(cfg);
    return Promise.resolve({ ok: true, msg: 'ACME 配置已保存', cfg: cfg.acme });
  }
  function sslApply(B) {
    var mgr = getManager(B);
    var issuer = global.JY_AcmeIssuer ? new global.JY_AcmeIssuer(mgr) : null;
    if (!issuer) return Promise.resolve({ ok: false, msg: 'ACME 引擎未加载' });
    var cfg = Core.loadConfig();
    issuer.configure(cfg.acme.provider, cfg.acme.staging);
    var domains = Array.isArray(B.domains) ? B.domains : String(B.domains || '').split(/[,，]/).map(function (x) { return x.trim(); }).filter(Boolean);
    return issuer.apply(domains, String(B.challenge || 'http-01'), B.site_name || '', B.auto_deploy !== false, String(B.email || ''), {
      eab_kid: B.eab_kid, eab_hmac: B.eab_hmac, offline: B.offline, skip_precheck: B.skip_precheck
    }).then(function (r) {
      return { ok: r.ok, msg: r.msg, data: r.data || {} };
    });
  }

  function remoteGet() {
    var cfg = Core.loadConfig(), r = Object.assign({}, cfg.remote || {});
    r.password_set = !!r.password; r.password = '';
    return Promise.resolve({ ok: true, cfg: r });
  }
  function remoteSet(B) {
    var cfg = Core.loadConfig(), r = cfg.remote || {};
    ['enable', 'host', 'port', 'user', 'root', 'key_path'].forEach(function (k) { if (B[k] != null) r[k] = B[k]; });
    if (B.password) r.password = B.password;
    if (B.clear_password) r.password = '';
    cfg.remote = r; Core.saveConfig(cfg);
    var safe = Object.assign({}, r); safe.password = ''; safe.password_set = !!r.password;
    return Promise.resolve({ ok: true, msg: '跨机同步配置已保存', cfg: safe });
  }
  function remoteTest() {
    // iOS WebView 无法直接 SSH；用 HTTP 探测目标机 80 端口的验证路径
    var r = Core.loadConfig().remote || {};
    if (!r.enable || !r.host) return Promise.resolve({ ok: false, msg: '请先启用并填写跨机同步主机' });
    var url = 'http://' + r.host + '/';
    return Core.httpGet(url, 'GET').then(function (resp) {
      return { ok: true, msg: '目标机 HTTP 可达（HTTP ' + resp.status + '）', data: { host: r.host, status: resp.status } };
    }).catch(function (e) {
      return { ok: false, msg: '目标机不可达：' + e.message + '（iOS 版跨机文件写入需目标机开放验证目录的 HTTP 写入接口）' };
    });
  }
  function openUrl(B) {
    var url = String(B.url || '');
    if (!/^https?:\/\//.test(url)) return Promise.resolve({ ok: false, msg: '仅支持 http(s) 链接' });
    if (global.Capacitor && global.Capacitor.Browser && global.Capacitor.Browser.open) {
      global.Capacitor.Browser.open({ url: url }).catch(function () {});
    } else { global.open && global.open(url, '_blank', 'noopener'); }
    return Promise.resolve({ ok: true, msg: '' });
  }

  /* ---------- 覆盖前端 api()：所有请求走本地路由 ---------- */
  global.JY_api = function (path, body) {
    return route(path, body);
  };
})(window);
