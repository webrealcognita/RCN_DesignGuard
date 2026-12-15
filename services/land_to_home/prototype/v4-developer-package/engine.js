(function(root){
'use strict';
const N=(v,k,min=0,max=1e9)=>{if(v===null||v===undefined||String(v).trim()===''||!Number.isFinite(Number(v))||Number(v)<min||Number(v)>max)throw Error('Invalid '+k);return Number(v)};
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const intersects=(a,b)=>a.x<b.x+b.w-1e-7&&a.x+a.w>b.x+1e-7&&a.y<b.y+b.d-1e-7&&a.y+a.d>b.y+1e-7;
const Terrain=typeof module!=='undefined'?require('./terrain.js'):root.RCNTerrain;
const bearings={N:0,E:90,S:180,W:270};
const round=x=>Math.round(x*100)/100;
function analyze(lot,products){
 let l={...lot}; for(const k of ['width','depth','front','rear','left','right','coverage','permeable','height','fall','budget','siteBase','slopeRate','contingency','paving','facadeCost','estateCost','servicesCost','landCost','maxStoreys','bedrooms'])l[k]=N(l[k],k,0,['coverage','permeable','contingency'].includes(k)?100:1e9);
 if(l.width<=0||l.depth<=0||!Object.hasOwn(bearings,l.facing))throw Error('Positive lot dimensions and cardinal frontage required');
 const env={x:l.left,y:l.front,w:round(l.width-l.left-l.right),d:round(l.depth-l.front-l.rear)};const area=l.width*l.depth;
 const obs=(l.obstacles||[]).map(o=>({name:String(o.name||'No-build zone'),x:N(o.x,'obstacle x'),y:N(o.y,'obstacle y'),w:N(o.w,'obstacle width',.01),d:N(o.d,'obstacle depth',.01)}));
 if(obs.some(o=>o.x+o.w>l.width+1e-7||o.y+o.d>l.depth+1e-7))throw Error('No-build zone outside lot');
 const warnings=['Rectangular screening only; survey, title, actual footprint and full statutory assessment required.','Permeability and cost are indicative; actual paving, soils, services and BOQ must be confirmed.'];
 if(!l.source?.trim()||!l.verified)warnings.push('Setback and rule inputs are unverified; no compliance or approval conclusion.');
 if(l.corner)warnings.push('Corner lot: verify secondary street setback, access and sightlines.');
 if(l.overlays?.trim())warnings.push('Overlay / covenant / estate items require specialist review: '+l.overlays);
 if(!l.soil||l.soil==='Unknown')warnings.push('Geotechnical classification unknown.');
 const terrain=Terrain.prepare(l.terrain,l.width,l.depth); const terrainCache=new Map(); if(terrain)warnings.push('Terrain source: '+terrain.source+'; estimate only, confirm survey and geotechnical data.');
 const results=products.map(p=>{
 const q={...p};for(const k of ['width','depth','area','height','storeys','beds','base','mirrorCost'])q[k]=N(q[k],p.name+' '+k,k==='mirrorCost'?0:.01);if(!['front','rear','left','right'].includes(q.living))throw Error('Invalid living side for '+q.name);
 const footprint=q.width*q.depth,coverage=footprint/area*100,permeability=Math.max(0,(area-footprint-l.paving)/area*100);let failures=[];
 if(q.width>env.w+1e-7||q.depth>env.d+1e-7)failures.push('Envelope dimensions exceeded');
 if(coverage>l.coverage+1e-7)failures.push('Site coverage exceeds supplied limit');
 if(permeability<l.permeable-1e-7)failures.push('Indicative permeability below supplied minimum');
 if(q.height>l.height)failures.push('Height exceeds supplied limit');if(q.storeys>l.maxStoreys)failures.push('Storeys exceed supplied limit');
 if(l.productType!=='Any'&&q.type!==l.productType)failures.push('Product type differs from brief');
 if(q.beds<l.bedrooms)failures.push('Bedrooms below brief');
 let candidates=[];if(!failures.length){
 // For fixed axis-aligned rectangles, feasible placements occur at envelope or obstacle edges.
 const xs=[env.x,env.x+env.w-q.width,...obs.flatMap(o=>[o.x-q.width,o.x+o.w])];
 const ys=[env.y,env.y+env.d-q.depth,...obs.flatMap(o=>[o.y-q.depth,o.y+o.d])]; if(terrain){for(let i=0;i<=4;i++){xs.push(env.x+(env.w-q.width)*i/4);ys.push(env.y+(env.d-q.depth)*i/4);}xs.push(env.x+terrain.cfg.margin,env.x+env.w-q.width-terrain.cfg.margin);ys.push(env.y+terrain.cfg.margin,env.y+env.d-q.depth-terrain.cfg.margin);}
 for(const x of xs)for(const y of ys){const rect={x,y,w:q.width,d:q.depth};if(x<env.x-1e-7||y<env.y-1e-7||x+q.width>env.x+env.w+1e-7||y+q.depth>env.y+env.d+1e-7||obs.some(o=>intersects(rect,o)))continue;
 let earth=null;if(terrain){let key=[x,y,q.width,q.depth].join(',');if(!terrainCache.has(key))terrainCache.set(key,Terrain.optimize(terrain,rect,obs));earth=terrainCache.get(key);if(earth.blocked)continue;}
 for(const mirrored of (q.mirror?[false,true]:[false])){const side=mirrored?({left:'right',right:'left'}[q.living]||q.living):q.living;const bearing=(bearings[l.facing]+({front:0,right:270,rear:180,left:90}[side]))%360;const solar=({0:100,90:70,180:25,270:45})[bearing];const cost=q.base+l.siteBase+(earth?earth.cost:l.fall*l.slopeRate)+l.facadeCost+l.estateCost+l.servicesCost+(mirrored?q.mirrorCost:0);const build=cost*(1+l.contingency/100),total=build+l.landCost;
 const target=l.budget>0?clamp(100-(Math.max(0,build-l.budget)/l.budget)*200,0,100):100;
 const clearance=clamp(Math.min(env.w-q.width,env.d-q.depth)*20,0,100);const siting=clamp(100-(y-l.front)*4-Math.abs(x-(env.x+(env.w-q.width)/2))*4,0,100);
 const score=terrain?.cfg?(.25*solar+.25*target+.15*clearance+.10*siting+.25*clamp(100-earth.cost/1500,0,100)-(earth.review?25:0)):(.30*solar+.35*target+.20*clearance+.15*siting); candidates.push({rect,earthworks:earth,mirrored,side,bearing,solar,score,build:Math.round(build),total:Math.round(total),breakdown:{base:q.base,site:l.siteBase,earthworksOrSlope:(earth?earth.cost:l.fall*l.slopeRate),facade:l.facadeCost,estate:l.estateCost,services:l.servicesCost,mirror:mirrored?q.mirrorCost:0,contingency:Math.round(cost*l.contingency/100)}});}}
 if(!candidates.length)failures.push(terrain?'No placement accommodates house and working platform within supplied lot/exclusions':'No placement avoids supplied exclusion zones');}
 candidates.sort((a,b)=>Number(!!a.earthworks?.review)-Number(!!b.earthworks?.review)||b.score-a.score||a.build-b.build);const best=candidates[0]||null;
 return {product:q,footprint:round(footprint),coverage:round(coverage),permeability:round(permeability),failures,best,status:failures.length?'Not suitable as supplied':best.earthworks?.review?'Fits geometry; retaining height requires specialist review':best.build>l.budget&&l.budget>0?'Fits supplied geometry; over budget':'Fits supplied screening constraints',range:best?[Math.round(best.build*.9),Math.round(best.build*1.15)]:null};});
 results.sort((a,b)=>Number(!a.best)-Number(!b.best)||Number(!!a.best?.earthworks?.review)-Number(!!b.best?.earthworks?.review)||(b.best?.score??-1)-(a.best?.score??-1));return {lot:l,area,env,obs,warnings,results,generated:new Date().toISOString(),engineVersion:'0.2.0',disclaimer:'Preliminary screening only; not planning/building approval, energy rating or construction quote.'};
}
const api={analyze};if(typeof module!=='undefined')module.exports=api;else root.RCN=api;
})(typeof window!=='undefined'?window:globalThis);
