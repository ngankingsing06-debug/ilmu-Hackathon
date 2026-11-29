// PROTOTYPE — same three screens rendered in the theme named by window.THEME (sbux | wise | uber).
const T = {
  sbux: {tag:'Direction A', title:'Warm coffee-shop style', en:'Reference: Starbucks DESIGN.md', sw:['#f2f0eb','#ffffff','#00754A','#006241','#1E3932','#c82014'],
    desc:'A beige background, white cards, and several shades of green, each with its own job. It looks like a shop, not an admin back end.',
    rules:[['Color','Warm beige for the page, not pure white; a brighter green for the main button, the brand green for headings, a dark green for key blocks'],['Shape','Every button is fully rounded; cards have 12px corners and a very faint shadow'],['Motif','A floating round main button at the bottom right, used here for "photograph the delivery"'],['Font','Manrope (the original font is not public; the substitute the guide suggests)']],
    fit:'The easiest to read in a kitchen during the day; green goes naturally with food.', risk:'The strongest association with Starbucks; the colours need retuning into our own.'},
  wise: {tag:'Direction B', title:'Neon green on light', en:'Reference: Wise DESIGN.md', sw:['#e8ebe6','#ffffff','#9fe870','#163300','#0e0f0c','#d03238'],
    desc:'A grey-green background and white cards with large rounded corners; the only accent colour is neon green, kept for the most important button. Headings are very bold.',
    rules:[['Color','Neon green only on the main button; "success" uses a separate dark green, never mixed'],['Shape','Cards and buttons all have 24px corners and no shadow; layers are told apart by background colour'],['Motif','A dark card with neon-green text, used for the most important block'],['Font','Inter, headings in the heaviest 900']],
    fit:'The closest to the yellow-green you already approved, just switched from dark to light.', risk:'Text on neon green has to be dark to stay readable.'},
  uber: {tag:'Direction C', title:'Stark black and white', en:'Reference: Uber DESIGN.md', sw:['#ffffff','#f3f3f3','#e2e2e2','#afafaf','#5e5e5e','#000000'],
    desc:'Only black, white and grey. The main button is a black pill, and each screen has only one. Very crisp, like a tool.',
    rules:[['Color','No second accent colour is allowed, so status is shown by shape and text'],['Shape','Everything tappable is a pill; cards have 16px corners and no shadow by default'],['Motif','Black blocks with white text, alternating with white blocks'],['Font','Inter, headings 700, buttons 500–600']],
    fit:'Large text and the strongest contrast; readable at a glance when busy.', risk:'Spoiled goods and items needing a check get no colour warning, which is a drawback for food safety.'},
};
const th = T[window.THEME];
const NAV = [['home','Today'],['scan','Receive'],['bread','Bake plan'],['cart','Orders'],['chart','Insights']];
const tabs = on => `<div class="tabbar">${NAV.map(([i,l])=>`<a class="${l===on?'on':''}">${ic(i)}${l}</a>`).join('')}</div>`;
const head = (t,s,{back=true,right=''}={}) => `<div class="hd">${back?`<span class="mini">${ic('back')}</span>`:''}<div><div class="t">${t}</div><div class="s">${s}</div></div><div class="r">${right}</div></div>`;
const steps = i => `<div class="steps">${['Invoice','Goods','Labels','Confirm'].map((l,k)=>`<span class="${k<i?'done':k===i?'on':''}">${k+1} · ${l}</span>`).join('')}</div>`;
const ph = (time, body, cap, extra='') => `<div class="pw"><div class="ph"><div class="scr"><div class="notch"></div><div class="sb"><span>${time}</span><span>●●● 5G ▮</span></div>${body}${extra}</div></div><div class="cap">${cap}</div></div>`;
const stp = (v,on) => `<span class="stp ${on?'on':''}"><span>${ic('minus',2.4)}</span><b>${v}</b><span>${ic('plus',2.4)}</span></span>`;

const s1 = ph('08:39', head('Check each item','AI suggests · you decide') + steps(1) + `<div class="body">
  <div class="c bad"><div class="row" style="align-items:flex-start"><span class="th"><svg viewBox="140 80 110 110" width="44" height="44">${eggTray({cracked:['1-3'],boxes:false})}</svg></span>
    <div style="flex:1"><div class="between"><b style="font-size:14px">Eggs · 300</b><span class="chip bad">${ic('x',3)}spoiled</span></div>
    <div class="sub" style="margin-top:4px">"2 eggs cracked, shell broken, yolk leaking."</div></div></div>
   <div class="between" style="margin-top:10px;font-size:13px"><b>Reject</b>${stp(2,true)}<span class="t2">Accept <b style="color:var(--text)">298</b></span></div></div>
  <div class="c warn"><div class="row" style="align-items:flex-start"><span class="th">🍓</span>
    <div style="flex:1"><div class="between"><b style="font-size:14px">Strawberries · 8</b><span class="chip warn">! check</span></div>
    <div class="sub" style="margin-top:4px">"1 punnet may have soft, dark spots. Bottom layer not visible."</div></div></div>
   <div class="row" style="margin-top:10px"><span class="btn sm outline" style="flex:1">Accept all 8</span><span class="btn sm danger" style="flex:1">Reject 1</span></div></div>
  <div class="c"><div class="row"><span class="th">🧈</span><div style="flex:1"><div class="between"><b style="font-size:14px">Butter · 1 block</b><span class="chip ok">${ic('check',3)}fresh</span></div><div class="sub" style="margin-top:3px">Wrapper sealed, no damage</div></div></div></div>
  <div class="c"><div class="row"><span class="th">🥛</span><div style="flex:1"><div class="between"><b style="font-size:14px">Fresh cream · 5</b><span class="chip ok">${ic('check',3)}fresh</span></div><div class="sub" style="margin-top:3px">Cartons intact</div></div></div></div>
  <div class="btn primary" style="margin-top:auto">Next · expiry labels ${ic('right',2.4)}</div></div>`, 'Staff: confirm each item');

const hrs=[18,34,41,38,52,47,40,31,36,42,25,8];
const s2 = ph('21:12', head('Today','Mon, 30 Nov · closed 19:30',{back:false,right:`<span class="chip ok">${ic('check',3)}POS synced</span>`}) + `<div class="body">
  <div class="c"><div class="between" style="align-items:flex-start"><div><div class="sub">Sales</div><div class="big" style="font-size:32px;margin-top:4px"><span style="font-size:15px;font-weight:600" class="t2">RM </span>1,486</div></div>
    <div style="text-align:right;font-size:12px;line-height:1.6"><b>412</b> <span class="t2">sold</span><br><b>31</b> <span class="t2">left over</span></div></div>
   <div style="display:flex;align-items:flex-end;gap:4px;height:46px;margin-top:12px">${hrs.map((v,i)=>`<div style="flex:1;height:${v/52*100}%;border-radius:4px;background:${i===4?'var(--bar-on)':'var(--bar)'}"></div>`).join('')}</div></div>
  <div class="c"><h4>Sold out early</h4>
   <div class="li"><span class="th sm">🥐</span><span style="flex:1">Kaya roll <span class="t2">35/35</span></span><span class="chip bad">2:00 pm</span></div>
   <div class="li"><span class="th sm">🥧</span><span style="flex:1">Egg tart <span class="t2">60/60</span></span><span class="chip warn">4:40 pm</span></div></div>
  <div class="row" style="gap:10px">
   <div class="c" style="flex:1"><div class="sub">Returns to send</div><b class="bad-t" style="font-size:19px">RM 7.90</b><div class="sub">2 eggs · 1 punnet</div></div>
   <div class="c" style="flex:1"><div class="sub">Waste today</div><b style="font-size:19px">RM 18</b><div class="sub">1 L cream expired</div></div></div>
  <div class="c hero"><div class="between"><h4>Tomorrow is ready</h4><span class="chip hero">~3 min</span></div>
   <div class="sub" style="margin-top:3px">Bake plan · 2 orders · 1 return · 1 price note</div>
   <div class="btn hero" style="margin-top:10px;padding:12px">Review &amp; send ${ic('right',2.4)}</div></div>
 </div>` + tabs('Today'), 'Owner: today\'s summary', window.THEME==='sbux' ? `<div class="fab">${ic('cam',2)}</div>` : '');

const rowsB=[['🥚','Eggs','330 + 30 − 268 = 92','5 trays','67.50',1],['🧈','Butter','7.2 + 1 − 4.6 = 3.6 kg','1 block','148.00'],['🥛','Cream','6 + 1 − 4 − 1 = 2 L','2','35.00']];
const s3 = ph('21:18', head('What to buy','Tue–Wed · edit any number',{right:`<span class="chip solid">RM 374.50</span>`}) + `<div class="body">
  <div class="c hero"><div class="between"><b style="font-size:14px">Bread flour · 2 bags</b><span class="chip hero">25 kg / bag</span></div>
   <div style="font-size:12px;margin-top:6px;font-variant-numeric:tabular-nums">38 need + 5 buffer − 12 in stock − 0 on the way = <b>31 kg</b> → 2 bags</div>
   <div class="sub" style="margin-top:3px">1 bag would leave you 6 kg short on Wednesday.</div></div>
  <div class="c"><div class="between"><b style="font-size:13px">Kilang Tepung Mewah</b><span class="chip">${ic('lock')}contract price</span></div>
   <div class="row" style="margin-top:10px"><span style="flex:1;font-size:13px">🌾 Bread flour</span>${stp('2 bags')}<b class="num" style="width:50px;text-align:right;font-size:12.5px">124.00</b></div>
   <div class="calc" style="margin-top:3px">38 + 5 − 12 − 0 = 31 kg</div></div>
  <div class="c"><b style="font-size:13px">Bakers' Mart Trading</b>
   ${rowsB.map(([e,n,c,q,rm,on])=>`<div style="padding-top:9px;margin-top:9px;border-top:1px solid var(--line)"><div class="row"><span style="flex:1;font-size:13px">${e} ${n}</span>${stp(q,on)}<b class="num" style="width:50px;text-align:right;font-size:12.5px">${rm}</b></div><div class="calc" style="margin-top:3px">${c}${on?' · <b class="ok-t">you changed 4 → 5</b>':''}</div></div>`).join('')}</div>
  <div class="btn primary" style="margin-top:auto">${ic('wa',2)}Draft 3 messages</div></div>`, 'Owner: purchase suggestions');

document.body.dataset.theme = window.THEME;
document.body.innerHTML = `<div class="board"><div class="notes"><span class="tag">${th.tag}</span><h1>${th.title}</h1><div class="en">${th.en}</div><p>${th.desc}</p>
  <div class="sw">${th.sw.map(c=>`<i style="background:${c}"></i>`).join('')}</div>
  <ul>${th.rules.map(([k,v])=>`<li><b>${k}</b><span>${v}</span></li>`).join('')}</ul>
  <p style="margin-top:14px"><b style="color:var(--board-text)">Good for: </b>${th.fit}<br><b style="color:var(--board-text)">Watch out: </b>${th.risk}</p></div>
  <div class="phones">${s1}${s2}${s3}</div></div>`;
