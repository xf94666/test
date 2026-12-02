// 网络层：壳里走 Java 桥（HttpURLConnection），浏览器里走同源 fetch
// 这样页面永远不会触发混合内容 / CORS，服务器可以只有 http
(function () {
  const hasNative = () => !!(window.Native && typeof window.Native.api === 'function');

  async function raw(path, opt) {
    opt = opt || {};
    if (hasNative()) {
      const body = opt.body == null ? '' : JSON.stringify(opt.body);
      const text = await Native.api('/api/v1' + path, opt.method || 'GET', body);
      if (text == null || text === '') throw new Error('服务器没有响应');
      return text;
    }
    const res = await fetch('/api/v1' + path, {
      method: opt.method || 'GET',
      headers: opt.body == null ? {} : { 'Content-Type': 'application/json' },
      body: opt.body == null ? undefined : JSON.stringify(opt.body),
    });
    const text = await res.text();
    if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + text.slice(0, 100));
    return text;
  }

  async function api(path, opt) {
    const text = await raw(path, opt);
    let obj;
    try { obj = JSON.parse(text); } catch (e) { throw new Error('返回格式不对：' + text.slice(0, 80)); }
    if (obj && obj.__error) throw new Error(obj.__error);
    return obj;
  }

  function serverBase() {
    if (hasNative() && window.Native.server) return Native.server();
    return location.origin;
  }

  window.QB = window.QB || {};
  QB.api = api;
  QB.raw = raw;
  QB.hasNative = hasNative;
  QB.serverBase = serverBase;
  QB.fileUrl = (p) => serverBase() + p;
})();
