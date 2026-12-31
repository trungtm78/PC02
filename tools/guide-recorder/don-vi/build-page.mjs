/**
 * Builds the guide of the 17 units:
 *   <out>/huong-dan-su-dung-don-vi.html   ONE file, clips inside (opened by double click, no server, no Internet)
 *   <out>/index.html + assets/            the same page with the clips beside it
 *
 *   node tools/guide-recorder/don-vi/build-page.mjs --clips=<folder of mp4 + jpg> --shots=<folder of jpg> --css=<style.css of the owner's guide> --out=<folder>
 *
 * The clips are kept in the file as base64 text and turned into a Blob when somebody presses play: a phone does not
 * play a video written as a data: address, and the page opens at once.
 */
import fs from 'fs';
import path from 'path';
import { GUIDE } from './content.mjs';

const arg = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split(/=(.*)/s)));
const css = fs.readFileSync(arg.css, 'utf8') + `
body{font-size:17px}.steps li{padding-left:46px}.sidebar nav a{font-size:14.5px}.sidebar nav a .num{color:#9ca3af}
.sidebar nav .group-label{font-size:12px;color:#9ca3af}.sidebar-header{position:static}
.when{background:#eff6ff;border-left:4px solid var(--primary);padding:10px 14px;border-radius:0 8px 8px 0;margin-bottom:16px}
.play{position:relative;display:block;width:100%;border:0;padding:0;background:#000;cursor:pointer}
.play img{display:block;width:100%;height:auto}
.play span{position:absolute;left:50%;bottom:5%;transform:translateX(-50%);background:#b45309;color:#fff;font-size:18px;font-weight:700;padding:12px 26px;border-radius:40px;white-space:nowrap;box-shadow:0 4px 14px rgba(0,0,0,.35)}
.play:focus-visible{outline:4px solid var(--accent)}
.h3{font-size:18px;font-weight:700;margin:18px 0 6px;color:var(--gray-800)}
.mistakes{list-style:none;background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:8px 18px;margin-bottom:16px}
.mistakes li{padding:8px 0 8px 26px;position:relative;border-bottom:1px solid #fef3c7}.mistakes li:last-child{border:0}.mistakes li::before{content:'⚠️';position:absolute;left:-4px}
.shot{width:100%;height:auto;border:1px solid var(--gray-300);border-radius:10px;margin-bottom:18px;display:block}
.faq{border:1px solid var(--gray-200);border-radius:10px;background:#fff;margin-bottom:10px;padding:14px 18px}.faq b.q{display:block;color:var(--primary);margin-bottom:4px}
.contact{border:3px dashed #dc2626;border-radius:12px;background:#fef2f2;padding:18px 20px;margin-top:22px}.contact h3{color:#b91c1c;margin-bottom:10px}
.contact p{margin:8px 0}.blank{display:inline-block;min-width:220px;border-bottom:2px dotted #b91c1c;color:#b91c1c}
.note.warn,.note.info{font-size:16px}.hero h1{font-size:28px}
@media(max-width:900px){.section{scroll-margin-top:66px}.hero{padding-top:70px}.play span{font-size:15px;padding:9px 18px}.section-head h2{font-size:20px}}
@media print{.play span{display:none}}`;
const file64 = (f) => fs.readFileSync(f).toString('base64');

function page(single) {
  const img = (dir, name) => (single ? `data:image/jpeg;base64,${file64(path.join(dir, `${name}.jpg`))}` : `assets/img/${name}.jpg`);
  let n = 0;
  let nav = '';
  let main = '';
  const clips = [];
  for (const group of GUIDE.groups) {
    nav += `<div class="group-label"><span>${group.icon}</span> ${group.label}</div>`;
    main += `<div class="group-divider"><h3>${group.icon}  ${group.label}</h3></div>`;
    for (const s of group.sections) {
      n += 1;
      nav += `<a href="#${s.id}"><span class="num">${n}</span><span class="txt">${s.title}</span></a>`;
      main += `<section class="section" id="${s.id}"><div class="section-head"><span class="idx">${n}</span><h2>${s.title}</h2></div>`;
      if (s.when) main += `<p class="when"><b>Khi nào cần:</b> ${s.when}</p>`;
      if (s.warn) main += `<div class="note warn">${s.warn}</div>`;
      if (s.clip) {
        const length = fs.readFileSync(path.join(arg.clips, `${s.clip}.time`), 'utf8').trim();
        clips.push(s.clip);
        main += `<div class="video-wrap"><button type="button" class="play" data-clip="${s.clip}" aria-label="Xem clip: ${s.title}"><img src="${img(arg.clips, s.clip)}" alt=""><span>▶ Bấm để xem clip (${length})</span></button></div>`;
      }
      if (s.steps) main += `<div class="h3">Các bước</div><ol class="steps">${s.steps.map((x) => `<li>${x}</li>`).join('')}</ol>`;
      if (s.shot) main += `<img class="shot" src="${img(arg.shots, s.shot)}" alt="Tìm đơn đã báo cáo trong một ngày">`;
      if (s.note) main += `<div class="note info">${s.note}</div>`;
      if (s.mistakes) main += `<div class="h3">Lỗi hay gặp</div><ul class="mistakes">${s.mistakes.map((x) => `<li>${x}</li>`).join('')}</ul>`;
      if (s.faq) main += s.faq.map(([q, a]) => `<div class="faq"><b class="q">${q}</b>${a}</div>`).join('');
      if (s.contact) main += `<!-- LIEN-HE: thay chữ trong ba thẻ span bên dưới --><div class="contact" id="lien-he"><h3>Liên hệ hỗ trợ (chưa điền)</h3>
<p>Quản trị viên phần mềm (mật khẩu, khoá tài khoản, xoá nhầm): <span class="blank">[họ tên, số điện thoại]</span></p>
<p>Đội 1 (đơn chưa giao, giao nhầm đơn vị): <span class="blank">[họ tên, số điện thoại]</span></p>
<p>Bộ phận thẩm định hồ sơ phường/xã: <span class="blank">[họ tên, số điện thoại]</span></p></div><!-- HET-LIEN-HE -->`;
      main += '</section>';
    }
  }
  const data = single ? clips.map((c) => `<script type="text/plain" id="clip-${c}">${file64(path.join(arg.clips, `${c}.mp4`))}</script>`).join('\n') : '';
  const script = `
(function(){
  var single=${single};
  function url(c){ if(!single) return 'assets/video/'+c+'.mp4';
    var b=atob(document.getElementById('clip-'+c).textContent),n=b.length,a=new Uint8Array(n);for(var i=0;i<n;i++)a[i]=b.charCodeAt(i);
    return URL.createObjectURL(new Blob([a],{type:'video/mp4'})); }
  document.querySelectorAll('.play').forEach(function(p){p.addEventListener('click',function(){
    var v=document.createElement('video');v.controls=true;v.autoplay=true;v.setAttribute('playsinline','');v.src=url(p.dataset.clip);
    p.replaceWith(v);v.focus();var r=v.play();if(r&&r.catch)r.catch(function(){});});});
  document.addEventListener('play',function(e){document.querySelectorAll('video').forEach(function(v){if(v!==e.target)v.pause();});},true);
  var nav=document.getElementById('nav'),side=document.getElementById('sidebar'),links=[].slice.call(nav.querySelectorAll('a'));
  document.getElementById('menuToggle').addEventListener('click',function(){side.classList.toggle('open');});
  nav.addEventListener('click',function(e){if(e.target.closest('a'))side.classList.remove('open');});
  var top=document.getElementById('toTop');addEventListener('scroll',function(){top.classList.toggle('show',scrollY>400);});
  top.addEventListener('click',function(){scrollTo({top:0,behavior:'smooth'});});
  if('IntersectionObserver' in window){var o=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting)links.forEach(function(a){a.classList.toggle('active',a.getAttribute('href')==='#'+e.target.id);});});},{rootMargin:'-20% 0px -70% 0px'});
    document.querySelectorAll('.section').forEach(function(s){o.observe(s);});}
})();`;
  return `<!DOCTYPE html>
<html lang="vi"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${GUIDE.title}</title><style>${css}</style></head><body>
<button class="menu-toggle" id="menuToggle" aria-label="Mở mục lục">☰</button>
<div class="layout"><aside class="sidebar" id="sidebar"><div class="sidebar-header"><div class="logo">🛡️ Hướng dẫn phần mềm PC02</div><div class="subtitle">Đội, cơ sở, tổ công tác</div></div><nav id="nav">${nav}</nav></aside>
<main class="main"><div class="hero"><span class="badge-top">Tài liệu hướng dẫn sử dụng</span><h1>${GUIDE.title}</h1>
<p class="lead">Dành cho Đội 2 đến Đội 6, Cơ sở 1, Cơ sở 2 và Tổ công tác Số 1 đến Số 10. Ví dụ trong tài liệu là Tổ công tác Số 1. Các đơn vị khác làm giống hệt, bằng tài khoản của đơn vị mình (riêng Tổ công tác Số 10: xem lưu ý ở mục 5).</p>
<div class="meta"><span>Địa chỉ: ${GUIDE.address}</span><span>${n} mục, ${clips.length} clip có lời đọc và phụ đề</span><span>Tên người, đơn thư trong clip đều là ví dụ</span></div></div>
<div id="sections">${main}</div></main></div>
<button class="to-top" id="toTop" aria-label="Lên đầu trang">↑</button>
${data}
<script>${script}</script></body></html>`;
}

fs.mkdirSync(path.join(arg.out, 'assets/video'), { recursive: true });
fs.mkdirSync(path.join(arg.out, 'assets/img'), { recursive: true });
fs.writeFileSync(path.join(arg.out, 'huong-dan-su-dung-don-vi.html'), page(true));
fs.writeFileSync(path.join(arg.out, 'index.html'), page(false));
for (const s of GUIDE.groups.flatMap((g) => g.sections)) {
  if (s.clip) { fs.copyFileSync(path.join(arg.clips, `${s.clip}.mp4`), path.join(arg.out, `assets/video/${s.clip}.mp4`)); fs.copyFileSync(path.join(arg.clips, `${s.clip}.jpg`), path.join(arg.out, `assets/img/${s.clip}.jpg`)); }
  if (s.shot) fs.copyFileSync(path.join(arg.shots, `${s.shot}.jpg`), path.join(arg.out, `assets/img/${s.shot}.jpg`));
}
console.log('MB', (fs.statSync(path.join(arg.out, 'huong-dan-su-dung-don-vi.html')).size / 1048576).toFixed(1));
