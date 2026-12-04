import {shops} from './price-history.js';

const el = id => document.getElementById(id);
const colors = {costco:'#5243a5',naver:'#157456',coupang:'#aa471d'};
const money = new Intl.NumberFormat('ko-KR',{maximumFractionDigits:2});
const won = n => money.format(n)+'원';

function html(tag,text,cls) {
  const node = document.createElement(tag);
  if (text) node.textContent=text;
  if (cls) node.className=cls;
  return node;
}

function svg(tag,attrs,text='') {
  const n=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for (const [key,value] of Object.entries(attrs)) n.setAttribute(key,String(value));
  if (text) n.textContent=text;
  return n;
}
const epochDay = day => Date.parse(day+'T00:00:00Z')/86400000;
const axisMoney = new Intl.NumberFormat('ko-KR',{notation:'compact',maximumFractionDigits:2});

function drawChart(days) {
  const plot=el('trend-plot'), left=64,right=382,top=18,bottom=140;
  const values=days.flatMap(d=>Object.keys(shops).map(k=>d[k]).filter(n=>n!=null));
  let min=Infinity,max=0;
  for (const n of values) {min=Math.min(min,n);max=Math.max(max,n);}
  const pad=max===min ? Math.max(0.01,min*0.08) : (max-min)*0.13;
  const lo=Math.max(0,min-pad),hi=max+pad;
  const first=epochDay(days[0].day),last=epochDay(days.at(-1).day);
  const posX=d=>last===first ? (left+right)/2 : left+(epochDay(d)-first)/(last-first)*(right-left);
  const posY=v=>bottom-(v-lo)/(hi-lo)*(bottom-top);
  const parts=[];
  for (const v of [hi,(lo+hi)/2,lo]) {
    const y=posY(v);
    const price=v>=100000 ? axisMoney.format(v) : money.format(Math.round(v*100)/100);
    parts.push(svg('line',{x1:left,x2:right,y1:y,y2:y,stroke:'#e3e1e9'}),
      svg('text',{x:left-6,y:y+4,'text-anchor':'end'},price+'원'));
  }
  for (const d of days.length>1 ? [days[0],days.at(-1)] : [days[0]]) {
    const anchor=days.length===1 ? 'middle' : d===days[0] ? 'start' : 'end';
    parts.push(svg('text',{x:posX(d.day),y:162,'text-anchor':anchor},d.day.replaceAll('-','.')));
  }
  parts.push(svg('line',{id:'trend-guide',y1:top,y2:bottom,stroke:'#938da2','stroke-dasharray':'3 4'}));
  for (const [market,color] of Object.entries(colors)) {
    const obs=days.filter(d=>d[market]!=null);
    if (obs.length>1) parts.push(svg('polyline',{points:obs.map(d=>posX(d.day)+','+posY(d[market])).join(' '),
      fill:'none',stroke:color,'stroke-width':2,'stroke-dasharray':{costco:'none',naver:'6 3',coupang:'2 3'}[market]}));
    for (const d of obs) {
      const x=posX(d.day),y=posY(d[market]);
      const marker=market==='costco' ? svg('circle',{cx:x,cy:y,r:4}) :
        market==='naver' ? svg('rect',{x:x-3,y:y-3,width:6,height:6}) :
        svg('path',{d:'M '+x+' '+(y-4)+' l 4 7 h -8 Z'});
      marker.setAttribute('fill',color);
      parts.push(marker);
    }
  }
  // Click or tap anywhere in a day's column. The same dates are keyboard
  // accessible through the select below the plot.
  for (let i=0;i<days.length;i++) {
    const x=posX(days[i].day);
    const start=i===0 ? left : (x+posX(days[i-1].day))/2;
    const end=i===days.length-1 ? right : (x+posX(days[i+1].day))/2;
    const hit=svg('rect',{x:start,y:top,width:end-start,height:bottom-top,fill:'transparent',
      'data-trend-day':days[i].day,'data-x':x});
    const text=Object.entries(shops).filter(([id])=>days[i][id]!=null).map(([id,name])=>name+' '+won(days[i][id]));
    hit.append(svg('title',{},[days[i].day,...text].join(' · ')));
    parts.push(hit);
  }
  plot.replaceChildren(...parts);
}

export function initPriceChart() {
  let history=null, key='', days=[], mode='pack';
  const dates=el('trend-day'), values=el('trend-values');
  function readDay() {
    const day=days.find(d=>d.day===dates.value);
    values.replaceChildren();
    if (!day) return;
    const plot=el('trend-plot');
    const x=plot.querySelector('[data-trend-day="'+day.day+'"]').getAttribute('data-x');
    const guide=el('trend-guide');
    guide.setAttribute('x1',x); guide.setAttribute('x2',x);
    for (const [id,name] of Object.entries(shops)) {
      const item=html('span'); item.append(html('i','','shop-dot '+id),document.createTextNode(name+' '+(day[id]==null?'—':won(day[id]))));
      values.append(item);
    }
  }
  dates.addEventListener('change',readDay);
  el('trend-plot').addEventListener('click',event=>{
    const day=event.target.closest('[data-trend-day]')?.getAttribute('data-trend-day');
    if (day) { dates.value=day; readDay(); }
  });
  function renderDays(keep) {
    days=(mode==='pack' ? history?.packDays : history?.days) || [];
    for (const basis of ['unit','pack']) el('trend-'+basis).setAttribute('aria-pressed',String(mode===basis));
    const basis=mode==='pack' ? '상품 판매가' : '개당 단가';
    el('trend-plot').setAttribute('aria-label','날짜별 '+basis+'. 아래에서 기록일을 선택하면 정확한 금액을 확인할 수 있어요.');
    const basisNote=mode==='pack' ? '묶음 전체 판매가이며 배송비는 제외해요.' : '온라인 단가는 배송비를 더한 판매가를 총개수로 나눈 값이에요.';
    const choices=history?.ambiguousMarkets || [];
    const chooseOption=choices.length ? choices.join('·')+' 링크에 여러 옵션 또는 구성이 있어요. 공동 기록에서 비교할 옵션을 선택하세요.' : '';
    el('trend-basis').textContent=basisNote+' 같은 날 같은 판매처의 여러 기록은 최저가를 표시해요.'+
      (days.length===1 ? ' 다른 날짜의 가격을 저장하면 변화를 볼 수 있어요.' : '')+
      (chooseOption ? ' '+chooseOption : '');
    el('trend-body').hidden=!days.length; el('trend-empty').hidden=Boolean(days.length);
    el('trend-empty').textContent=chooseOption || (history?.ambiguous ? '같은 이름의 상품이 여러 개예요. 공동 기록에서 규격을 선택하세요.' :
      mode==='pack' ? '상품 판매가를 저장하면 여기에 날짜별로 표시돼요.' : '총개수와 온라인 배송비까지 저장하면 개당 가격이 표시돼요.');
    dates.replaceChildren(); el('trend-plot').replaceChildren(); values.replaceChildren();
    if (!days.length) return;
    drawChart(days);
    for (const d of [...days].reverse()) dates.add(new Option(d.day,d.day));
    if (days.some(d=>d.day===keep)) dates.value=keep;
    readDay();
  }
  for (const basis of ['unit','pack']) el('trend-'+basis).addEventListener('click',()=>{
    if (mode!==basis) { mode=basis; renderDays(dates.value); }
  });
  return function render(next,productKey='') {
    if (next===history) return;
    const keep=key===productKey && dates.value!==days.at(-1)?.day ? dates.value : '';
    if (!history || key!==productKey) mode='pack';
    history=next; key=productKey; renderDays(keep);
  };
}
