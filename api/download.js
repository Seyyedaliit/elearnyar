const https = require('https');
const crypto = require('crypto');

const BASE_URL = 'elearn.uk.ac.ir';
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

const httpsAgent = new https.Agent({
  rejectUnauthorized: false,
  secureOptions: crypto.constants.SSL_OP_LEGACY_SERVER_CONNECT
});

function doRequest(options, postData = null, cookieMap = new Map(), timeoutMs = 20000, binary = false) {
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
        const buffer = Buffer.concat(chunks);
        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          body: binary ? buffer : buffer.toString('utf8')
        });
      });
    });

    req.on('error', (err) => reject(err));
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('پاسخی از سامانه ایلرن دریافت نشد (Timeout)'));
    });

    if (postData) {
      req.write(postData);
    }
    req.end();
  });
}

function getMimeType(filename) {
  const ext = (filename || '').split('.').pop().toLowerCase();
  const map = {
    pdf: 'application/pdf',
    zip: 'application/zip',
    rar: 'application/x-rar-compressed',
    '7z': 'application/x-7z-compressed',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ppt: 'application/vnd.ms-powerpoint',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    xls: 'application/vnd.ms-excel',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    gif: 'image/gif',
    txt: 'text/plain; charset=utf-8',
    mp4: 'video/mp4',
    mp3: 'audio/mpeg'
  };
  return map[ext] || 'application/octet-stream';
}

function sanitizeFilename(name) {
  if (!name) return 'elearn_file';
  return String(name).replace(/[\\/:*?"<>|\r\n]/g, '_').trim() || 'elearn_file';
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition, X-File-Name');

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
  const guid = String(body.guid || '').trim();
  const isExercise = Boolean(body.isExercise);
  const suggestedFilename = String(body.filename || '').trim();

  if (!username || !password) {
    return res.status(400).json({ error: 'اطلاعات ورود یافت نشد.' });
  }
  if (!guid) {
    return res.status(400).json({ error: isExercise ? 'این تمرین فایلی برای دریافت ندارد.' : 'شناسه فایل یافت نشد.' });
  }
  if (!tcInfoId) {
    return res.status(400).json({ error: 'شناسه درس نامعتبر است.' });
  }

  const cookieMap = new Map();

  try {
    // 1. Establish session & Login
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

    // 3. Prepare file download on server session
    const prepEndpoint = isExercise ? '/STCoursepage.aspx/GetExFile' : '/STCoursepage.aspx/GetLearnFile';
    const prepPayload = JSON.stringify(isExercise ? { ExcId: guid } : { LeId: guid });

    const prepRes = await doRequest({
      path: prepEndpoint,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'X-Requested-With': 'XMLHttpRequest',
        'Referer': courseUrl
      }
    }, prepPayload, cookieMap, 10000);

    if (prepRes.statusCode !== 200) {
      return res.status(502).json({ error: `خطا در آماده‌سازی فایل از سرور دانشگاه (کد: ${prepRes.statusCode})` });
    }

    if (prepRes.body && prepRes.body.includes('nodate')) {
      return res.status(400).json({ error: 'پیش از شروع مهلت، امکان دریافت فایل وجود ندارد.' });
    }

    // 4. Download actual binary file from /DownLoad.ashx
    const dlRes = await doRequest({
      path: '/DownLoad.ashx',
      method: 'GET',
      headers: {
        'Referer': courseUrl
      }
    }, null, cookieMap, 45000, true);

    if (dlRes.statusCode !== 200 || !dlRes.body || dlRes.body.length === 0) {
      return res.status(502).json({ error: 'فایل مورد نظر در سرور دانشگاه یافت نشد یا خالی است.' });
    }

    // Determine filename from Content-Disposition or fallback
    let filename = suggestedFilename;
    const disp = dlRes.headers['content-disposition'] || '';
    if (disp.includes('filename=')) {
      const match = disp.match(/filename\*?=(?:UTF-8'')?["']?([^"';]+)["']?/i);
      if (match && match[1]) {
        try {
          filename = decodeURIComponent(match[1]);
        } catch (e) {
          filename = Buffer.from(match[1], 'latin1').toString('utf8');
        }
      }
    }
    if (!filename) {
      filename = `elearn_file_${Date.now()}${isExercise ? '.pdf' : '.dat'}`;
    }
    filename = sanitizeFilename(filename);

    const contentType = dlRes.headers['content-type'] || getMimeType(filename);
    const encodedName = encodeURIComponent(filename);

    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="elearn_file"; filename*=UTF-8''${encodedName}`);
    res.setHeader('X-File-Name', encodedName);
    res.setHeader('Content-Length', dlRes.body.length);
    return res.status(200).send(dlRes.body);

  } catch (err) {
    console.error('Download API error:', err);
    return res.status(500).json({ error: 'خطا در دانلود فایل: ' + (err.message || 'خطای سرور') });
  }
};
