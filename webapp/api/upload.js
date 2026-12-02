const https = require('https');
const crypto = require('crypto');

const BASE_URL = 'elearn.uk.ac.ir';
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

const httpsAgent = new https.Agent({
  rejectUnauthorized: false,
  secureOptions: crypto.constants.SSL_OP_LEGACY_SERVER_CONNECT
});

function doRequest(options, postData = null, cookieMap = new Map(), timeoutMs = 25000) {
  return new Promise((resolve, reject) => {
    const headers = Object.assign({}, options.headers || {});
    if (cookieMap.size > 0) {
      headers['Cookie'] = Array.from(cookieMap.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
    }
    headers['User-Agent'] = USER_AGENT;
    if (postData && !headers['Content-Length']) {
      headers['Content-Length'] = Buffer.isBuffer(postData) ? postData.length : Buffer.byteLength(postData, 'utf8');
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
            const k = firstPart.substring(0, eqIdx).trim();
            const v = firstPart.substring(eqIdx + 1).trim();
            cookieMap.set(k, v);
          }
        });
      }

      const chunks = [];
      res.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
      res.on('end', () => {
        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          body: Buffer.concat(chunks).toString('utf8')
        });
      });
    });

    req.on('error', (err) => reject(err));
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('زمان ارسال فایل به سرور دانشگاه به پایان رسید (Timeout)'));
    });

    if (postData) {
      req.write(postData);
    }
    req.end();
  });
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  let body = req.body || {};
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) {}
  }

  const username = String(body.username || '').trim();
  const password = String(body.password || '').trim();
  const tcInfoId = String(body.tcInfoId || '').trim();
  const excId = String(body.excId || '').trim();
  const filename = String(body.filename || 'answer.pdf').replace(/[\\/:*?"<>|\r\n]/g, '_').trim();
  const description = String(body.description || '').trim();
  const fileBase64 = String(body.fileBase64 || '').trim();

  if (!username || !password) {
    return res.status(400).json({ error: 'اطلاعات ورود یافت نشد.' });
  }
  if (!tcInfoId || !excId) {
    return res.status(400).json({ error: 'شناسه درس یا تمرین نامعتبر است.' });
  }
  if (!fileBase64) {
    return res.status(400).json({ error: 'فایلی برای ارسال انتخاب نشده است.' });
  }

  const fileBuffer = Buffer.from(fileBase64, 'base64');
  const fileSize = fileBuffer.length;
  if (fileSize === 0) {
    return res.status(400).json({ error: 'فایل انتخاب شده خالی است.' });
  }

  const cookieMap = new Map();

  try {
    // 1. Login
    await doRequest({ path: '/index.aspx', method: 'GET' }, null, cookieMap, 10000);

    const loginPayload = JSON.stringify({
      valuser: username,
      valpass: password,
      setpass: '0'
    });

    const loginRes = await doRequest({
      path: '/Index.aspx/get_login',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Accept': 'application/json, text/javascript, */*; q=0.01',
        'X-Requested-With': 'XMLHttpRequest',
        'Referer': 'https://elearn.uk.ac.ir/index.aspx'
      }
    }, loginPayload, cookieMap, 10000);

    let loginData = {};
    try { loginData = JSON.parse(loginRes.body); } catch (e) {}
    if (!loginData.d || loginData.d.Item1 !== 'ok') {
      return res.status(401).json({ error: 'نام کاربری یا کلمه عبور اشتباه است.' });
    }

    // 2. Bind course session
    const encodedTcId = encodeURIComponent(tcInfoId);
    const courseUrl = `https://elearn.uk.ac.ir/STCoursepage.aspx?CLid=${encodedTcId}`;
    await doRequest({ path: `/STCoursepage.aspx?CLid=${encodedTcId}`, method: 'GET' }, null, cookieMap, 10000);

    await doRequest({
      path: '/STCoursepage.aspx/GetInfo',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'X-Requested-With': 'XMLHttpRequest',
        'Referer': courseUrl
      }
    }, '{}', cookieMap, 10000);

    // 3. Multipart POST to /UploadAnswer.ashx?ExcId=...&&StNu=...
    const boundary = '----WebKitFormBoundary' + Date.now();
    const headerPart = Buffer.from(
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="file"; filename="${filename}"\r\n` +
      `Content-Type: application/octet-stream\r\n\r\n`,
      'utf8'
    );
    const footerPart = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
    const multipartBody = Buffer.concat([headerPart, fileBuffer, footerPart]);

    const uploadPath = `/UploadAnswer.ashx?ExcId=${encodeURIComponent(excId)}&&StNu=${encodeURIComponent(username)}`;
    const upRes = await doRequest({
      path: uploadPath,
      method: 'POST',
      headers: {
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        'Referer': courseUrl
      }
    }, multipartBody, cookieMap, 45000);

    if (upRes.statusCode !== 200) {
      return res.status(502).json({ error: `خطا در آپلود فایل به سرور دانشگاه (کد: ${upRes.statusCode})` });
    }

    // 4. Call SaveAnswer
    const dotIdx = filename.lastIndexOf('.');
    const fileType = dotIdx >= 0 ? filename.substring(dotIdx) : '';

    const savePayload = JSON.stringify({
      ExcId: excId,
      ExcDesc: description,
      FileName: filename,
      FileType: fileType,
      FileSize: String(fileSize),
      IsEdit: 'false'
    });

    const saveRes = await doRequest({
      path: '/STCoursepage.aspx/SaveAnswer',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'X-Requested-With': 'XMLHttpRequest',
        'Referer': courseUrl
      }
    }, savePayload, cookieMap, 15000);

    if (saveRes.body && (saveRes.body.includes('oksave') || saveRes.body.includes('okedit'))) {
      return res.status(200).json({ status: 'ok', message: 'پاسخ تمرین با موفقیت ارسال و ثبت شد.' });
    } else {
      return res.status(500).json({ error: 'خطا در ثبت نهایی پاسخ: ' + (saveRes.body || 'پاسخ نامشخص') });
    }

  } catch (err) {
    console.error('Upload API error:', err);
    return res.status(500).json({ error: 'خطا در ارسال تمرین: ' + (err.message || 'خطای سرور') });
  }
};
