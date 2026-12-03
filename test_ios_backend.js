/* iOS 版 JS 后端端到端测试：用 mock 面板验证签名与全功能路由 */
'use strict';
const path = require('path');

// ---- 浏览器环境垫片 ----
global.window = global;
const store = {};
global.localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; }
};
global.TextEncoder = require('util').TextEncoder;
global.TextDecoder = require('util').TextDecoder;
global.Blob = global.Blob || class Blob { constructor(parts, o) { this.parts = parts; this.size = parts.reduce((a, x) => a + (x.length || 0), 0); this.type = (o && o.type) || ''; } };
Object.defineProperty(global, 'crypto', { value: require('crypto').webcrypto, configurable: true });
// Node fetch 需 --experimental，Node22 默认有
if (!global.fetch) global.fetch = require('undici').fetch;

const MOCK = 'http://127.0.0.1:8899';
const KEY = 'TESTKEY123';

// 加载内核
require('./www/js/bt-core.js');
require('./www/js/bt-manager.js');
require('./www/js/acme.js');
require('./www/js/bt-api.js');

const C = global.BtCore;
const route = global.JY_route;

// 配置指向 mock
C.saveConfig(Object.assign(C.defaultConfig(), { url: MOCK, key: KEY }));

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS ' + name); }
  else { fail++; console.log('  FAIL ' + name + (extra ? ' :: ' + String(extra).slice(0, 120) : '')); }
}

async function main() {
  console.log('=== 1. 签名 / 内核 ===');
  check('md5(abc)', C.md5('abc') === '900150983cd24fb0d6963f7d28e17f72');
  check('makeToken', C.makeToken('abcdef0123456789abcdef0123456789', 1700000000) === '18a533c6052829fd69983b273a05253b');
  check('xor 往返', C.unxorB64(C.xorB64('中文secret123')) === '中文secret123');

  console.log('=== 2. 连接测试（验签） ===');
  let r = await route('/api/test', { url: MOCK, key: KEY });
  check('api/test 验签通过', r.ok === true, JSON.stringify(r));
  check('base 正确', r.base === MOCK, r.base);

  console.log('=== 3. 站点列表 ===');
  r = await route('/api/mgr/quick', { op: 'list_sites' });
  check('list_sites ok', r.ok === true, JSON.stringify(r).slice(0, 200));
  check('list_sites 有数据', r.data && r.data.length > 0, JSON.stringify(r).slice(0, 200));

  console.log('=== 4. load_all 全量加载 ===');
  r = await route('/api/mgr/load_all', { sections: ['sites', 'databases', 'ftp', 'crontab', 'firewall'] });
  check('load_all ok', r.ok === true, JSON.stringify(r).slice(0, 200));
  check('含 sites 段', !!(r.data && r.data.sections && r.data.sections.sites), JSON.stringify(r).slice(0, 200));

  console.log('=== 5. SSL 视图（未配置站点） ===');
  r = await route('/api/mgr/quick', { op: 'site_ssl', site_name: 'a.com' });
  check('site_ssl 返回结构', r.ok === true && r.data && 'has_ssl' in r.data, JSON.stringify(r).slice(0, 200));

  console.log('=== 6. 域名列表 ===');
  r = await route('/api/mgr/quick', { op: 'site_domains', name: 'a.com' });
  check('site_domains ok', r.ok === true, JSON.stringify(r).slice(0, 200));
  check('域名是数组', r.data && Array.isArray(r.data), JSON.stringify(r).slice(0, 200));

  console.log('=== 7. 数据库列表 ===');
  r = await route('/api/mgr/quick', { op: 'list_databases' });
  check('list_databases ok', r.ok === true, JSON.stringify(r).slice(0, 200));

  console.log('=== 8. 文件目录归一 ===');
  r = await route('/api/mgr/quick', { op: 'list_files', path: '/www/wwwroot/a.com' });
  check('list_files ok', r.ok === true, JSON.stringify(r).slice(0, 200));
  check('文件是数组', r.data && Array.isArray(r.data), JSON.stringify(r).slice(0, 200));

  console.log('=== 9. 系统信息 ===');
  r = await route('/api/mgr/quick', { op: 'system_info' });
  check('system_info ok', r.ok === true, JSON.stringify(r).slice(0, 200));

  console.log('=== 10. 诊断 ===');
  r = await route('/api/mgr/diagnose', {});
  check('diagnose ok', r.ok === true, JSON.stringify(r).slice(0, 200));

  console.log('=== 11. 配置/档案路由 ===');
  r = await route('/api/config', { url: MOCK, key: KEY, days: 25 });
  check('save config', r.ok === true, JSON.stringify(r));
  r = await route('/api/config', {});
  check('read config days=25', r.config && r.config.days === 25, JSON.stringify(r.config || {}).slice(0, 100));
  r = await route('/api/profiles', { action: 'save', pname: 'P1', url: MOCK, key: KEY });
  check('profile saved', r.ok === true, JSON.stringify(r).slice(0, 150));
  r = await route('/api/profiles', { action: 'list' });
  check('profile listed', r.profiles && r.profiles.length === 1, JSON.stringify(r).slice(0, 150));

  console.log('=== 12. 创建站点（幂等） ===');
  r = await route('/api/mgr/quick', { op: 'create_site', webname: 'newsite-mock.com', ps: 'test', ftp: false, sql: false });
  check('create_site 有返回', r && typeof r.ok === 'boolean', JSON.stringify(r).slice(0, 200));

  console.log('=== 13. 跨机配置 ===');
  r = await route('/api/remote/set', { enable: true, host: '1.2.3.4', password: 'secret' });
  check('remote set', r.ok === true, JSON.stringify(r).slice(0, 150));
  r = await route('/api/remote/get', {});
  check('密码不明文回传', r.cfg && r.cfg.password === '' && r.cfg.password_set === true, JSON.stringify(r.cfg || {}));

  console.log('=== 14. SSL 配置 ===');
  r = await route('/api/ssl/configure', { provider: 'letsencrypt', staging: false });
  check('ssl configure', r.ok === true, JSON.stringify(r).slice(0, 150));
  r = await route('/api/ssl/providers', {});
  check('ssl providers', r.ok === true && r.providers.length >= 2, JSON.stringify(r).slice(0, 150));

  console.log('=== 15. SSL 一键申请 / 一键续期（离线模式验证链路） ===');
  r = await route('/api/ssl/apply', {
    domains: 'apply-mock.example.com', challenge: 'http-01',
    site_name: 'apply-mock.example.com', auto_deploy: false, offline: true
  });
  check('ssl/apply 提交成功', r.ok === true && !!(r.data && r.data.job_id),
        JSON.stringify(r).slice(0, 200));
  const applyJid = r.data && r.data.job_id;
  console.log('  [DEBUG] apply返回 job_id=',applyJid,'完整=',JSON.stringify(r).slice(0,300));
  if (applyJid) {
    const jobsNow = await route('/api/ssl/jobs', {});
    console.log('  [DEBUG] jobs列表=', JSON.stringify(jobsNow).slice(0,300));
    r = await route('/api/ssl/job?id=' + encodeURIComponent(applyJid), {});
    check('ssl/job 能查到申请任务', r.ok === true && !!r.job, JSON.stringify(r).slice(0, 150));
  }
  r = await route('/api/mgr/quick', {
    op: 'ssl_renew_site', id: '1', site_name: 'renew-mock.example.com', offline: true
  });
  check('一键续期本站路由接通', r && typeof r.ok === 'boolean',
        JSON.stringify(r).slice(0, 200));
  r = await route('/api/renew', { names: ['renew-all-mock.example.com'], offline: true });
  check('续期全部可续期路由接通', r && typeof r.ok === 'boolean',
        JSON.stringify(r).slice(0, 200));

  console.log('\n========== 结果: ' + pass + ' 通过 / ' + fail + ' 失败 ==========');
  process.exit(fail ? 1 : 0);
}
main().catch(e => { console.error('测试异常:', e); process.exit(2); });
