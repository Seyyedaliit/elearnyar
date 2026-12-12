const https = require('https');
const crypto = require('crypto');

const BASE_URL = 'elearn.uk.ac.ir';
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

const httpsAgent = new https.Agent({
  rejectUnauthorized: false,
  secureOptions: crypto.constants.SSL_OP_LEGACY_SERVER_CONNECT
});

function doRequest(options, postData = null, cookieMap = new Map(), timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const headers = Object.assign({}, options.headers || {});
    if (cookieMap.size > 0) {
      headers['Cookie'] = Array.from(cookieMap.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
    }
    headers['User-Agent'] = USER_AGENT;
    if (postData && !headers['Content-Length']) {
      headers['Content-Length'] = Buffer.byteLength(postData, 'utf8');
    }

    const reqOptions = {
      hostname: BASE_URL,
      port: 443,
      path: options.path,
      method: options.method || 'GET',
      headers: headers,
      agent: httpsAgent,
      timeout: timeoutMs
    };

    const req = https.request(reqOptions, (res) => {
      const setCookies = res.headers['set-cookie'];
      if (setCookies) {
        setCookies.forEach((sc) => {
          const firstPart = sc.split(';')[0];
          const eqIdx = firstPart.indexOf('=');
          if (eqIdx > 0) {
            cookieMap.set(firstPart.substring(0, eqIdx).trim(), firstPart.substring(eqIdx + 1).trim());
          }
        });
      }

      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve({ statusCode: res.statusCode, headers: res.headers, body: data }));
    });

    req.on('error', (err) => reject(err));
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('پاسخی از سامانه ایلرن دریافت نشد (Timeout)'));
    });

    if (postData) req.write(postData);
    req.end();
  });
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  let body = req.body || {};
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) {}
  }

  const username = String(body.username || '').trim();
  const password = String(body.password || '').trim();
  const tcguid = String(body.tcguid || '').trim();

  if (!username || !password) {
    return res.status(400).json({ error: 'اطلاعات ورود یافت نشد.' });
  }
  if (!tcguid) {
    return res.status(400).json({ error: 'شناسه کلاس مجازی یافت نشد. لطفاً یک بار رفرش کنید.' });
  }

  const cookieMap = new Map();

  try {
    // 1. Login
    await doRequest({ path: '/index.aspx', method: 'GET' }, null, cookieMap, 8000);
    const loginRes = await doRequest({
      path: '/Index.aspx/get_login',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Accept': 'application/json, text/javascript, */*; q=0.01',
        'X-Requested-With': 'XMLHttpRequest',
        'Referer': 'https://elearn.uk.ac.ir/index.aspx'
      }
    }, JSON.stringify({ valuser: username, valpass: password, setpass: '0' }), cookieMap, 10000);

    let loginData = {};
    try { loginData = JSON.parse(loginRes.body); } catch (e) {}
    if (!loginData.d || loginData.d.Item1 !== 'ok') {
      return res.status(401).json({ error: 'نام کاربری یا کلمه عبور اشتباه است.' });
    }

    // 2. Visit STClassList.aspx
    await doRequest({
      path: '/STClassList.aspx',
      method: 'GET',
      headers: { 'Referer': 'https://elearn.uk.ac.ir/index.aspx' }
    }, null, cookieMap, 8000);

    // 3. Call STClasslist.aspx/GetClassLink
    const linkRes = await doRequest({
      path: '/STClasslist.aspx/GetClassLink',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Accept': 'application/json, text/javascript, */*; q=0.01',
        'X-Requested-With': 'XMLHttpRequest',
        'Referer': 'https://elearn.uk.ac.ir/STClassList.aspx'
      }
    }, JSON.stringify({ tcguid }), cookieMap, 12000);

    let linkObj = {};
    try { linkObj = JSON.parse(linkRes.body); } catch (e) {}
    const d = String(linkObj.d || '').trim();

    if (d === 'nostartclass') {
      return res.status(400).json({ error: 'ساعت شروع کلاس نیست!' });
    }
    if (d === 'resno' || !d) {
      return res.status(401).json({ error: 'نشست کاربری منقضی شده است. لطفاً دوباره تلاش کنید.' });
    }
    if (d === 'error') {
      return res.status(502).json({ error: 'خطای ورود به کلاس مجازی!' });
    }
    if (d.startsWith('http://') || d.startsWith('https://')) {
      return res.status(200).json({ status: 'ok', url: d });
    }
    return res.status(502).json({ error: 'پاسخ نامعتبر از سامانه: ' + d });
  } catch (err) {
    console.error('ClassLink API error:', err);
    return res.status(500).json({ error: 'خطا در اتصال به کلاس مجازی: ' + (err.message || 'خطای سرور') });
  }
};
