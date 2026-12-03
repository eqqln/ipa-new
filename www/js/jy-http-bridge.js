/* ============================================================
 * jy-http-bridge.js — 自研原生 HTTP 插件的 WebView 侧桥接
 * Capacitor 9 在 WebView 注入全局 Capacitor 对象；
 * registerPlugin 注册名为 JyHttp 的插件（对应 Swift @objc(JyHttpPlugin)）。
 * 浏览器环境（测试/预览）下不注册，bt-core 自动回退到 fetch。
 * ============================================================ */
(function (global) {
  'use strict';
  var C = global.Capacitor;
  try {
    if (C && typeof C.registerPlugin === 'function' && C.isNativePlatform && C.isNativePlatform()) {
      global.JyHttp = C.registerPlugin('JyHttp');
    } else if (C && C.Plugins && C.Plugins.JyHttp) {
      global.JyHttp = C.Plugins.JyHttp;
    }
  } catch (e) {
    // 浏览器/测试环境：不注册，走 fetch 回退
  }
})(window);
