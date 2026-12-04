import {naverComparison, perPiece} from './household-prices.js';
import {canonicalOfferUrl, matchesOffer} from './online-records.js?v=20261204-links';

export const shops = {costco:'코스트코', naver:'네이버', coupang:'쿠팡'};
const normalize = value => String(value ?? '').normalize('NFKC').toLowerCase().replace(/\s+/gu,'');

export function costcoCount(row) {
  return row?.pieceCount ?? (['개','매'].includes(row?.unit) ? row.quantity : null);
}

export function recordDay(row) {
  const date = row.day || row.purchasedOn || row.observedOn;
  if (date) {
    const stamp = /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(date+'T00:00:00Z') : NaN;
    return Number.isFinite(stamp) && new Date(stamp).toISOString().startsWith(date) ? date : '';
  }
  const time = Date.parse(row.saved_at);
  return Number.isFinite(time) ? new Date(time + 9*3600000).toISOString().slice(0,10) : '';
}

function selectedListing(row) {
  const primary = canonicalOfferUrl(row.url);
  const urls = new Set(primary ? [primary] : []);
  // A redirect may drop itemId/vendorItemId. A recorded detail URL retains
  // priority over that less specific address; resolve aliases only for shares.
  if (row.resolved && (!primary || !/\/products\/\d+\/?$/u.test(new URL(primary).pathname))) {
    const resolved = canonicalOfferUrl(row.resolved);
    if (resolved) urls.add(resolved);
  }
  const pieces=Number(row.pieces);
  return {urls, title:normalize(row.title), pieces:Number.isSafeInteger(pieces) && pieces>0 ? pieces : null};
}

function listingHistory(rows, form) {
  const selected=selectedListing(form);
  const linked=rows.map(row=>({row,listing:selectedListing(row)}))
    .filter(({listing})=>[...listing.urls].some(url=>selected.urls.has(url)));
  const compatible=(wanted,actual)=>!wanted || !actual || wanted===actual;
  // Older rows can have an empty title or count. Include those only when the
  // other saved observations for this link leave one possible interpretation.
  const titles=new Set(), counts=new Set(), allTitles=new Set(), allCounts=new Set();
  for (const {listing} of linked) {
    if (listing.title) allTitles.add(listing.title);
    if (listing.pieces) allCounts.add(listing.pieces);
    if (listing.title && compatible(selected.pieces,listing.pieces)) titles.add(listing.title);
    if (listing.pieces && compatible(selected.title,listing.title)) counts.add(listing.pieces);
  }
  if ((!selected.title && titles.size>1) || (!selected.pieces && counts.size>1)) {
    return {rows:[],ambiguous:true};
  }
  const confirmed=(wanted,actual,known)=>actual ? compatible(wanted,actual) :
    known.size===0 || (known.size===1 && (!wanted || known.has(wanted)));
  return {rows:linked.filter(({listing})=>{
    const possibleTitles=listing.pieces && listing.pieces===selected.pieces ? titles : allTitles;
    const possibleCounts=listing.title && listing.title===selected.title ? counts : allCounts;
    return confirmed(selected.title,listing.title,possibleTitles) &&
      confirmed(selected.pieces,listing.pieces,possibleCounts);
  }).map(({row})=>row),ambiguous:false};
}

export function productHistory(costcoRows, onlineRows, context) {
  const parents = new Map(costcoRows.filter(r=>r.submission).map(r=>[r.submission,r]));
  const parentOf = row => row.market ? row.parent : row.submission;
  const identityOf = row => {
    const parent = row.market && parents.get(row.parent);
    return {...(parent || row), parent:parentOf(row)};
  };
  const candidates = [...costcoRows,...onlineRows].filter(row => {
    const item = identityOf(row);
    if (item.parent && item.parent===context.parent) return true;
    if (context.pack && item.pack && normalize(context.pack)!==normalize(item.pack)) return false;
    return matchesOffer(item,context);
  });
  // An exact name can still refer to different sizes or product codes.
  const ambiguous = ['pack','itemNo','barcode'].some(key => !context[key] &&
    new Set(candidates.map(row=>normalize(identityOf(row)[key])).filter(Boolean)).size>1);
  const relevant = ambiguous ? candidates.filter(row=>context.parent && parentOf(row)===context.parent) : candidates;
  const costco = relevant.filter(row=>!row.market);
  const offers=[], ambiguousMarkets=[];
  for (const market of ['naver','coupang']) {
    const form=context.offerLinks?.find(row=>row.market===market);
    if (form) {
      const group=listingHistory(onlineRows.filter(row=>row.market===market),form);
      if (group.ambiguous) ambiguousMarkets.push(shops[market]);
      offers.push(...group.rows);
    } else {
      offers.push(...relevant.filter(row=>row.market===market));
    }
  }
  const points = new Map(), packPrices = new Map();
  function addPoint(series,day,market,price) {
    if (!series.has(day)) series.set(day,{day});
    const point=series.get(day);
    if (point[market]==null || price<point[market]) point[market]=price;
  }
  for (const row of [...costco,...offers]) {
    const market = row.market || 'costco', day = recordDay(row);
    if (!day) continue;
    const total=perPiece(row.price,1);
    if (total!=null) addPoint(packPrices,day,market,total);
    const price = market==='costco' ? perPiece(row.price,costcoCount(row)) :
      naverComparison(null,null,row.price,row.pieces,row.shipping).naverPerPiece;
    if (price!=null) addPoint(points,day,market,price);
  }
  const sortedDays=series=>[...series.values()].sort((a,b)=>a.day.localeCompare(b.day));
  return {days:sortedDays(points),packDays:sortedDays(packPrices),ambiguous,ambiguousMarkets};
}

