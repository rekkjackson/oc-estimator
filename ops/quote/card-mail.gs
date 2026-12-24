// Fixed-purpose relay owned by the Outside Concepts Workspace account.
// Do not log requests. No Gmail mailbox, Drive or contact access is needed.
function doPost(e) {
  const result = text => ContentService.createTextOutput(text);
  try {
    if (!e || !e.postData || e.postData.length > 1024) return result('denied');
    const {ticket,to,code} = JSON.parse(e.postData.contents);
    if (typeof ticket !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(ticket) ||
        typeof code !== 'string' || !/^\d{6}$/.test(code) ||
        typeof to !== 'string' || to.length > 160 || !/^[a-z0-9._+%-]+@[a-z0-9.-]+\.[a-z]{2,63}$/.test(to)) return result('denied');
    const check = UrlFetchApp.fetch('https://oc-quote.pages.dev/api/card-mail', {
      method:'post', contentType:'application/json', payload:JSON.stringify({ticket,to,code}),
      followRedirects:false, muteHttpExceptions:true
    });
    if (check.getResponseCode() !== 200 || check.getContentText() !== 'ok') return result('denied');
    MailApp.sendEmail({to, name:'Outside Concepts Landscaping', subject:'Verify your email for card setup',
      body:'Your Outside Concepts verification code is ' + code + '. It expires in 10 minutes.\n\nEnter it only on Instant Quote. We will never ask you to share it by phone or email. If you did not request a code, ignore this email.'});
    return result('sent');
  } catch (_) { return result('unavailable'); }
}
