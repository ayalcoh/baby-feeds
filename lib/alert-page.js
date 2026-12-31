// What /alerts serves. In Hebrew, because it is a set of steps for the parents; iPhone button names stay in English.
export const ICON = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAALQAAAC0BAMAAADP4xsBAAAAMFBMVEX9yk32xE7zwU7ywU7xwU7wwE7vv06Vf1QlL1sXJVwVJFwVI1wUI1wTI1wMHV0EGF3mqcE/AAAEqklEQVR42u2aT2gcVRjAvzdTqkKSmVSssZDsYjDEmN0doi3WoniKNJqqxbZQqqi1W7xI9SQ9aS929yI9pBhySCAWqQetEVeIWqFaFGu3u5mkh0LqbjbE/rM7m6ChjTPjwfxxM/NmvjfzllB5c9o/M7/95rff+96feeRXqNUhgUALtEALtEALtEAL9Nqg17GcfB5a1dqgs7vVS3M1QZsvfVR5ZlKrBfri6ZRhHNPR58tJdNCPnYw/2i/PN2EvIOiRavHqoRgkMvkS/+SbvfQywHiZ1CCvn6wYAOYjHxe4o606AgAQrxjc0bY6XLjjaoiVM3oXk7DAFz05nQQlCgBFNfn0eZ55nd11a7B8Iw8AstZ43zvnSlFeDT3/RqqcJg+qAPD3p0b3jYOqHuWDzr2S6p9K2lkAANKtjn5Tbu9BsBFCsq8fTm+JX1j5e7SBg+09cxzQ5kNH08nqf651dM/jC12hM8Sa6U8fWJUTk90nf96fCx312PaHd2Udn7aOvnnIrwT61Wtzc+qvGefH5c2DTX88EC5q/ff3el2bXzxTGomGQZvxTTvdpcq3dzwnhUHr+Uw95avWL/48FQ2ONuN1L1CrUSzyrBQcrefPWvQMyJfG1KBoM1H3vEcJjUWataA1ZOK7DV7FeeaTWT1gXlttp9qveFx7a/6uclMwIWZciXnmT+yet2eDofX8nHehkPNeRjzSx9rqNzAwtx/PBULbkRN+Pax6WQskZGx6xPYrbl5GPKImNxO+PYkyHiRqM7K34ov2ajUeUSs/Irrkm1oAIdMfKv7kiYFYAPTstR2IEZIdJPkQMQPYSl+BGW09cSbnj7Z66M1KosczvsYT6cq1p5jR04Mo2aXPFWZ05XocdddllRlNytE1dg1QYUYrOLCtfFmoWdTMeW11IqeeKmFvjQTFtjqo54kVM4EWaIEWaIEWaIEWaIH+v6JtZrSKJLMP3W3Fd3Vo8bhMmwTSllr04g+4GQd9jUiiTf6LyGmj3dGXY0LbLSdyOLSV+C3OJEQv6kjVdCMSzYeKTj6aESmkDw8j7kIYfNCNSGF90I1IYX3QjbgKYfJBNSKF9kE1IoX2QTXiJoTRB82IFN4HzYgU3gfNiIsQZh8UIxIHHxQjEgcfFCNOIW4+pOp+wSpgjKxz+jizYfWtkIVvq0Evru7cGpuP12t+aGgYcnb/61+tersw4OzYNzqeWTmEkHMGBDp2+qJBTjhGFoZV/XMk6jjFtr9XfdGmS36Q6stslxuTNew4xHFMwmKkRhfyCuxuLXPL8tLwZxpf9MTpJQnkfZ0r2tr2wdBSIm5swIWNdG01R5ZS+/bdR6Z4ov/zLNb7qSv70D22km5mS1+Bo2sz8lXL8pttyL1gyKiVCmaKwWEuo9YOzTXqqkeWhKdrUti30s9UFJ6tUfpJWY5BzvRP8RTS0Da89LKzEZkhyM2k9Vuvbvp3P4c8vv9KE8+o5a/bhrsAAOSO+cPIoortCszI0WMHAOCXi6l6zvVazry7Pg0Au3v3YvfAovcEd2aOEAC4/60hZNAMG3fNidfK0Hh9BEtmQIN1gSjGvVGoAVqsPQm0QAu0QAu0QAv0nYL+ByRDtcxd95EfAAAAAElFTkSuQmCC", "base64");

// Shows the alert. A tap opens the page, which confirms a night alert.
export const SW = `self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("push", e => {
  let n; try { n = e.data.json().notification; } catch { return; } // then the iPhone shows the message itself
  e.waitUntil(self.registration.showNotification(n.title, { body: n.body, lang: n.lang, dir: n.dir, icon: "/alerts/icon", data: n.navigate }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  if (e.notification.data) e.waitUntil(self.clients.openWindow(e.notification.data));
});`;

// The Home Screen icon opens the page with the same link, so the phone can still join from there.
export const manifest = k => ({ name: "התראת הנקה", short_name: "התראת הנקה", lang: "he", dir: "rtl", id: "/alerts", scope: "/alerts",
  start_url: "/alerts" + (k ? "?k=" + k : ""), display: "standalone", background_color: "#0B1640", theme_color: "#0B1640",
  icons: [{ src: "/alerts/icon", sizes: "180x180", type: "image/png" }] });

export const page = ({ k, key, nonce }) => `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="התראת הנקה"><meta name="theme-color" content="#0B1640">
<link rel="manifest" href="/alerts/app${k ? "?k=" + k : ""}"><link rel="apple-touch-icon" href="/alerts/icon"><title>התראת הנקה</title>
<style nonce="${nonce}">
*{box-sizing:border-box}[hidden]{display:none!important}
body{margin:0;min-height:100dvh;background:#0B1640;color:#fff;font:18px/1.5 ui-rounded,-apple-system,system-ui,sans-serif;padding:max(32px,env(safe-area-inset-top)) 24px 40px;max-width:480px;margin-inline:auto}
h1{font-size:30px;line-height:1.2;margin:0 0 12px}p{margin:0 0 20px;color:#C3CDEE}ol{padding-inline-start:26px;margin:0 0 24px}li{margin-bottom:14px}li::marker{color:#F2C14E;font-weight:700}
bdi{font-weight:700;color:#fff}button{display:block;width:100%;min-height:56px;border:0;border-radius:16px;font:inherit;font-weight:700;margin-bottom:12px;background:#F2C14E;color:#1A1405}
button.quiet{background:#22336F;color:#fff}button:disabled{opacity:.5}#say{min-height:27px;color:#F2C14E}.note{font-size:15px;margin-top:20px}
</style></head><body>
<main id="install" hidden><h1>התראת הנקה בטלפון הזה</h1><p>שלושה צעדים, פעם אחת.</p><ol>
<li>לוחצים על כפתור השיתוף <bdi>Share</bdi> ב-Safari.</li><li>בוחרים <bdi>Add to Home Screen</bdi> ואז <bdi>Add</bdi>.</li><li>פותחים את הסמל החדש "התראת הנקה" במסך הבית.</li></ol></main>
<main id="ask" hidden><h1>להפעיל את ההתראה?</h1><p>הטלפון יצלצל 4 שעות אחרי תחילת ההנקה האחרונה. בלילה, 22:00 עד 8:00, הצלצול חוזר כל 2 דקות עד שמאשרים או מתחילים הנקה.</p><button data-op="on">הפעלת ההתראה</button></main>
<main id="live" hidden><h1>ההתראה פועלת</h1><p id="next"></p><button data-op="test">בדיקה: צלצול בעוד 10 שניות</button><button class="quiet" data-op="off">כיבוי בטלפון הזה</button>
<p class="note">במצב שקט הטלפון רק רוטט. בלילה צריך להשאיר את הצליל פועל, ולאשר את "התראת הנקה" במצב השינה.</p></main>
<main id="stuck" hidden><h1 id="why"></h1><p id="fix"></p></main>
<p id="say" role="status"></p>
<script nonce="${nonce}">
const K=${JSON.stringify(k)},KEY=${JSON.stringify(key)},$=id=>document.getElementById(id);
const show=id=>{for(const m of document.querySelectorAll("main"))m.hidden=m.id!==id};
const stuck=(a,b)=>{$("why").textContent=a;$("fix").textContent=b;show("stuck")};
const say=t=>{$("say").textContent=t};
let sub=null;
async function call(op,more){
  const r=await fetch("/alerts",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({op,sub,...more})});
  if(r.status===403){const e=new Error();e.name="Link";throw e}
  if(!r.ok)throw new Error(r.status);
  return r.json();
}
function draw(s){
  if(!s.on)return show("ask");
  $("next").textContent=s.next&&s.next>Date.now()?"הצלצול הבא: "+new Date(s.next).toLocaleTimeString("he-IL",{hour:"2-digit",minute:"2-digit",timeZone:"Asia/Jerusalem"})+", אם לא תתחיל הנקה לפני כן.":"הצלצול הבא ייקבע כשתתחיל הנקה.";
  show("live");
}
const oldLink=()=>stuck("הקישור פג","צריך לבקש מ-Claude קישור חדש להתראה, ולהוסיף אותו שוב למסך הבית.");
async function run(op,more){
  if(op==="on"){
    // Asked first, in the tap itself: the iPhone allows the question only then.
    if(await Notification.requestPermission()!=="granted")return stuck("ההתראות חסומות","פותחים Settings, Notifications, \\u201Cהתראת הנקה\\u201D, ומפעילים Allow Notifications ו-Sounds. אחר כך פותחים את הסמל שוב.");
    const reg=await navigator.serviceWorker.ready;
    sub=(await reg.pushManager.getSubscription()??await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:KEY})).toJSON();
  }
  const s=await call(op,op==="on"?{k:K}:more);draw(s);
  say(op==="test"?"נועלים את הטלפון עכשיו ומחכים לצלצול.":op==="ack"?"אושר. הצלצול נעצר.":"");
}
for(const b of document.querySelectorAll("[data-op]"))b.onclick=async()=>{
  b.disabled=true;say("");
  try{await run(b.dataset.op)}catch(e){e.name==="Link"?oldLink():say("זה לא הצליח. בודקים את החיבור לאינטרנט ומנסים שוב.")}
  b.disabled=false;
};
(async()=>{
  if(!(navigator.standalone||matchMedia("(display-mode: standalone)").matches))return show("install");
  if(!("serviceWorker" in navigator&&"PushManager" in window))return stuck("הטלפון הזה לא תומך","צריך iPhone עם iOS 16.4 ומעלה.");
  const reg=await navigator.serviceWorker.register("/alerts/sw",{scope:"/alerts"});
  sub=(await reg.pushManager.getSubscription())?.toJSON()??null;
  if(!sub||Notification.permission!=="granted")return show("ask");
  const ack=+new URLSearchParams(location.search).get("ack");
  try{await run(ack?"ack":"state",ack?{start:ack}:{})}catch(e){e.name==="Link"?show("ask"):stuck("אין חיבור","סוגרים את הדף ופותחים שוב כשיש אינטרנט.")}
})().catch(()=>stuck("משהו השתבש","סוגרים את הדף ופותחים אותו שוב."));
</script></body></html>`;
