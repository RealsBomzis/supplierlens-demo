'use strict';
const $=id=>document.getElementById(id),L=SupplierLens;
let dataSets={old:null,new:null},files={old:null,new:null},result=null,maps={old:{},new:{}};
const SAMPLE_OLD='SKU;Product;Cost;Pack;UOM\n00120;Steel brackets;"12,50";10;pcs\n00121;Threaded bolt;"6,00";12;pcs\n00122;Plumber\'s tape;"4,00";1;pcs\n00123;Oil seal;"0,80";1;pcs\n00124;Rubber boot;"1,50";1;pcs\n00126;Washer;"2,00";1;pcs\n00127;Gasket;"1,234";1;pcs\n00128;Hose;"9,00";1;pcs';
const SAMPLE_NEW='Code;Item;Net Price;Pack size;Unit\n00120;Steel brackets;"15,00";10;pcs\n00121;Threaded bolt;"5,40";10;pcs\n00122;Plumber\'s tape;"4,00";1;pcs\n00123;Oil seal;"0,90";1;pcs\n00124;Rubber boot;"1,40";1;pcs\n00125;Work gloves;"6,30";1;pcs\n00127;Gasket;"1,30";1;pcs\n00128;Hose;"9,50";1;pcs\n00128;Hose spare;"9,75";1;pcs\n00128;Hose re-entry;"9,90";1;pcs';
function message(text,kind='error') {const el=$('message');el.textContent=text;el.className=kind;el.hidden=!text;}
function guess(headers,terms) {return headers.find(h=>terms.some(t=>h.toLowerCase().replace(/[^a-z0-9]/g,'').includes(t)))||'';}
const columns=[['Sku',['sku','itemcode','article','productid','stockcode','code','ean','barcode']],['Price',['netprice','unitprice','purchaseprice','cost','price','net']],['Product',['description','product','itemname','name','title','item']],['Pack',['packsize','packqty','caseqty','pack','quantityper']],['Unit',['uom','unitofmeasure','unit']]];
function fillMap(prefix,dataset) {
  for(const [field,terms] of columns) {
    const el=$(prefix+field),chosen=guess(dataset.headers,terms);
    el.replaceChildren(new Option(field==='Product'||field==='Pack'||field==='Unit'?'— Not mapped —':'— Choose a column —',''));
    for(const header of dataset.headers)el.add(new Option(header,header));
    el.value=chosen; maps[prefix][field.toLowerCase()]=el.value;
    el.onchange=()=>{maps[prefix][field.toLowerCase()]=el.value;hideResult();};
  }
}
function hideResult(){result=null;$('results').hidden=true;}
function maybeShowMapping(){
  $('mapping').hidden=!(dataSets.old&&dataSets.new);
  if(dataSets.old&&dataSets.new){fillMap('old',dataSets.old);fillMap('new',dataSets.new);}
  hideResult();
}
function sample() {
  message('');
  files={old:null,new:null};$('oldFile').value='';$('newFile').value='';
  dataSets.old=L.parseCSV(SAMPLE_OLD);dataSets.new=L.parseCSV(SAMPLE_NEW);
  $('oldName').textContent='Sample previous · 8 rows · semicolon CSV';
  $('newName').textContent='Sample current · 10 rows · semicolon CSV';
  maybeShowMapping();
  for(const p of ['old','new']){$(p+'Currency').value='EUR';$(p+'Basis').value='pack';}
  $('numberFormat').value='auto';$('threshold').value='10';
  $('mapping').scrollIntoView({behavior:'smooth',block:'start'});
}
$('demo').addEventListener('click',sample);
async function loaded(which, file) {
  if(!file)return;
  files[which]=file;dataSets[which]=null;
  $('mapping').hidden=true;hideResult();message('');
  try{
    if(file.size>10*1024*1024)throw Error('Files larger than 10 MB are not supported. Split the catalogue or export a smaller CSV.');
    if(!/\.(csv|tsv|txt)$/i.test(file.name))throw Error('Unsupported file type. Export the worksheet as CSV or TSV first.');
    const decoded=L.decodeBuffer(await file.arrayBuffer(),$(which+'Encoding').value);
    const parsed=L.parseCSV(decoded.text);
    dataSets[which]=parsed;
    $(which+'Currency').value='unknown';$(which+'Basis').value='unknown';
    $(''+which+'Name').textContent=file.name+' · '+parsed.rows.length.toLocaleString()+' records · '+(parsed.delimiter==='\t'?'tab':parsed.delimiter===';'?'semicolon':'comma')+' · '+decoded.encoding;
    if(decoded.warning)message(decoded.warning,'warning');
    maybeShowMapping();
  }catch(e){$(''+which+'Name').textContent='Unable to read '+file.name;message((which==='old'?'Previous':'Replacement')+' file: '+e.message);}
}
for(const p of ['old','new']){
  $(p+'File').addEventListener('change',e=>loaded(p,e.target.files[0]));
  $(p+'Encoding').addEventListener('change',()=>{if(files[p])loaded(p,files[p]);});
}
function money(value){return value==null?'—':Number(value).toLocaleString('en-GB',{minimumFractionDigits:2,maximumFractionDigits:4});}
const statusClass={'Review':'review','Pack changed':'pack','Large change':'large','Removed':'removed','Added':'added','Changed':'changed','Unchanged':'unchanged'};
function visibleRows(){const filter=$('filter').value;return result.rows.filter(row=>filter==='All'||filter==='Action needed'?filter==='All'||row.status!=='Unchanged':row.status===filter);}
function render(){
  if(!result)return;
  const all=visibleRows(),display=all.slice(0,250),tbody=$('rows');tbody.replaceChildren();
  for(const row of display){
    const tr=document.createElement('tr');
    const values=[row.sku,row.name,row.status,money(row.oldPrice),money(row.newPrice),row.pct==null?'—':(row.pct>0?'+':'')+row.pct.toFixed(2)+'%',row.note||'—'];
    values.forEach((value,i)=>{const td=document.createElement('td');if(i===2){const el=document.createElement('span');el.className='pill '+statusClass[row.status];el.textContent=value;td.appendChild(el);}else{td.textContent=value;if(i===6)td.className='note';}tr.appendChild(td);});
    tbody.appendChild(tr);
  }
  if(!display.length){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=7;td.textContent='No rows match the selected filter.';tr.appendChild(td);tbody.appendChild(tr);}
  $('rowcount').textContent='Showing '+Math.min(all.length,250).toLocaleString()+' of '+all.length.toLocaleString()+' matching records';
}
function run(){
  message('');
  try {
    if(!dataSets.old||!dataSets.new)throw Error('Please load both files first.');
    const mk=p=>({sku:maps[p].sku,price:maps[p].price,name:maps[p].product,pack:maps[p].pack,unit:maps[p].unit});
    const settings={numberFormat:$('numberFormat').value,oldCurrency:$('oldCurrency').value,newCurrency:$('newCurrency').value,oldBasis:$('oldBasis').value,newBasis:$('newBasis').value};
    const threshold=Number($('threshold').value);
    if(!$('threshold').value.trim())throw Error('Enter a change threshold.');
    result=L.compare(dataSets.old,dataSets.new,mk('old'),mk('new'),threshold,settings);
    $('results').hidden=false;
    const counts=[['Products compared',result.summary.total],['Price alerts',result.summary.large],['Review needed',result.summary.review+result.summary.packChanged],['New products',result.summary.added],['Missing products',result.summary.removed]];
    const stats=$('stats');stats.replaceChildren();
    for(const [label,count] of counts){const el=document.createElement('div');el.className='stat';const n=document.createElement('strong');n.textContent=count;const t=document.createElement('span');t.textContent=label;el.append(n,t);stats.appendChild(el);}
    const warn=$('warnings');warn.replaceChildren();
    if(result.errors.length){const title=document.createElement('strong');title.textContent=result.errors.length+' input checks / warnings';warn.appendChild(title);const ul=document.createElement('ul');for(const error of result.errors.slice(0,30)){const li=document.createElement('li');li.textContent=error;ul.appendChild(li);}warn.appendChild(ul);if(result.errors.length>30){const p=document.createElement('p');p.textContent='Additional warnings omitted from this preview. Fix source data and compare again.';warn.appendChild(p);}}
    else{warn.textContent='No input warnings found. Still review the output before import.';}
    $('filter').value='Action needed';render();$('results').scrollIntoView({behavior:'smooth',block:'start'});
  }catch(e){hideResult();message(e.message);$('message').scrollIntoView({behavior:'smooth',block:'center'});}
}
$('run').addEventListener('click',run);
$('filter').addEventListener('change',render);
$('download').addEventListener('click',()=>{
  if(!result)return;
  const output=L.csv(result.rows.filter(r=>r.status!=='Unchanged'));
  const blob=new Blob(['\uFEFF',output],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download='supplierlens-exceptions.csv';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
});

for(const id of ['oldCurrency','newCurrency','oldBasis','newBasis','numberFormat','threshold'])$(id).addEventListener('change',hideResult);
