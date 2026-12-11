/* SupplierLens v2. Pure browser/Node comparison logic. No dependencies. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.SupplierLens = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const MAX_CHARACTERS = 12000000;
  const MAX_RECORDS = 100000;

  function assertText(value) {
    const text = String(value == null ? '' : value).replace(/^\uFEFF/, '');
    if (!text.trim()) throw Error('File is empty. Choose a CSV with a header and product rows.');
    if (text.length > MAX_CHARACTERS) throw Error('File is too large for this browser tool (12 million characters maximum).');
    if (text.includes('\u0000')) throw Error('Unexpected null characters. Check the file encoding or export as UTF-8 CSV.');
    return text;
  }
  function candidateWidths(sample, delimiter) {
    let widths = [], fields = 1, quoted = false, i = 0;
    for (; i < sample.length && widths.length < 12; i++) {
      const c = sample[i];
      if (c === '"') {
        if (quoted && sample[i + 1] === '"') { i++; continue; }
        quoted = !quoted;
      } else if (!quoted && c === delimiter) fields++;
      else if (!quoted && (c === '\n' || c === '\r')) {
        widths.push(fields);
        fields = 1;
        if (c === '\r' && sample[i + 1] === '\n') i++;
      }
    }
    if (fields > 1) widths.push(fields);
    return widths;
  }
  function detectDelimiter(text) {
    const first = text.match(/^sep=([,;\t])\r?\n/i);
    if (first) return first[1];
    let best = ',', score = -Infinity;
    for (const delimiter of [',', ';', '\t']) {
      const widths = candidateWidths(text.slice(0, 20000), delimiter);
      if (!widths.length) continue;
      const top = widths.slice(0, 10), mean = top.reduce((a,b) => a+b,0)/top.length;
      const consistent = top.filter(w => w === top[0]).length / top.length;
      const candidate = (top[0] > 1 ? 30 : 0) + consistent * 4 + Math.min(mean,10)/10 - (1-consistent)*6;
      if (candidate > score) {score = candidate; best = delimiter;}
    }
    return best;
  }
  function parseCSV(input, options = {}) {
    let text = assertText(input), delimiter = options.delimiter && options.delimiter !== 'auto' ? options.delimiter : detectDelimiter(text);
    if (![',',';','\t'].includes(delimiter)) throw Error('Delimiter must be comma, semicolon or tab.');
    const sep = text.match(/^sep=([,;\t])\r?\n/i);
    if (sep) { if (options.delimiter && options.delimiter !== 'auto' && options.delimiter !== sep[1]) throw Error('CSV separator directive conflicts with selected delimiter.'); text = text.slice(sep[0].length); }
    let records = [], cells = [], cell = '', quoted = false, closed = false, line = sep ? 2 : 1, startLine = line;
    const flush = () => {
      cells.push(cell);
      if (cells.some(s => s.trim() !== '')) {
        if (records.length >= MAX_RECORDS + 1) throw Error('More than 100,000 rows. Split the input into smaller files.');
        records.push({cells, line:startLine});
      }
      cells = []; cell = ''; closed = false; startLine = line;
    };
    for (let i=0; i<text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c === '"' && text[i+1] === '"') {cell += '"'; i++;}
        else if (c === '"') {quoted = false; closed = true;}
        else if (c === '\r') {if (text[i+1] === '\n') i++; cell += '\n'; line++;}
        else {cell += c; if (c === '\n') line++;}
      } else if (c === delimiter) {
        cells.push(cell); cell = ''; closed = false;
      } else if (c === '\r' || c === '\n') {
        if (c === '\r' && text[i+1] === '\n') i++;
        line++; flush();
      } else if (c === '"') {
        if (closed || cell.trim()) throw Error('Invalid quote near line '+line+'. Put text containing quotes inside quoted CSV fields.');
        quoted = true; cell = '';
      } else if (closed) {
        if (c !== ' ' && c !== '\t') throw Error('Unexpected character after a closing quote on line '+line+'.');
      } else cell += c;
    }
    if (quoted) throw Error('Unclosed quoted field near line '+startLine+'.');
    if (cells.length || cell) flush();
    if (!records.length) throw Error('No CSV records found.');
    const headers = records.shift().cells.map(h => h.trim());
    if (headers.length < 2) throw Error('At least two columns are required. Check the CSV delimiter.');
    if (headers.some(h => !h)) throw Error('CSV header contains a blank column name.');
    if (new Set(headers.map(h => h.toLocaleLowerCase())).size !== headers.length) throw Error('Duplicate column names were found in the CSV header.');
    const rows = [], rowNumbers = [];
    for (const record of records) {
      if (record.cells.length !== headers.length) throw Error('Line '+record.line+' has '+record.cells.length+' columns; the header has '+headers.length+'. Fix the malformed row before comparing.');
      const item = {};
      for (let i=0; i<headers.length; i++) item[headers[i]] = record.cells[i];
      rows.push(item); rowNumbers.push(record.line);
    }
    if (!rows.length) throw Error('File contains headers but no product rows.');
    return {headers, rows, rowNumbers, delimiter, count:rows.length};
  }
  function numberDetails(value, format='auto') {
    let s = String(value == null ? '' : value).trim();
    if (!s) return {value:null,reason:'Blank price'};
    if (!['auto','EU','US'].includes(format)) return {value:null,reason:'Invalid number-format setting'};
    s = s.replace(/^\s*(EUR|USD|GBP|€|\$|£)\s*/i,'').replace(/\s*(EUR|USD|GBP|€|\$|£)\s*$/i,'').trim();
    if (!/^[+]?\d[\d.,' \u00a0\u202f]*$/.test(s)) return {value:null,reason:'Invalid non-negative price'};
    if (/[ '\u00a0\u202f]/.test(s) && !/^[+]?\d{1,3}(?:[ '\u00a0\u202f]\d{3})+(?:[.,]\d{1,4})?$/.test(s)) return {value:null,reason:'Invalid spaced thousands grouping'};
    s = s.replace(/[ \u00a0\u202f']/g,'');
    const commas = (s.match(/,/g)||[]).length, dots = (s.match(/\./g)||[]).length;
    if (commas && dots) {
      const decimal = s.lastIndexOf(',') > s.lastIndexOf('.') ? ',' : '.';
      const thousand = decimal === ',' ? '.' : ',';
      const parts = s.split(decimal);
      if (parts.length !== 2 || !/^\d{1,4}$/.test(parts[1])) return {value:null,reason:'Invalid decimal precision'};
      const intPart = parts[0];
      if (!new RegExp('^\\d{1,3}(?:\\'+thousand+'\\d{3})+$').test(intPart)) return {value:null,reason:'Invalid thousands grouping'};
      s = intPart.split(thousand).join('')+'.'+parts[1];
    } else if (commas || dots) {
      const sep = commas ? ',' : '.', parts = s.split(sep);
      if (parts.length === 2) {
        if (!parts[0] || !parts[1]) return {value:null,reason:'Incomplete number'};
        if (parts[1].length === 3 && parts[0].length <= 3 && format === 'auto') return {value:null,reason:'Ambiguous price (e.g. 1,234). Choose EU or US number format.'};
        const decimalIs = format === 'auto' ? true : (format === 'EU' ? sep === ',' : sep === '.');
        if (decimalIs) {
          if (parts[1].length > 4) return {value:null,reason:'More than four decimal places'};
          s = parts.join('.');
        } else {
          if (parts[1].length !== 3 || parts[0].length > 3) return {value:null,reason:'Invalid thousands grouping for selected number format'};
          s = parts.join('');
        }
      } else {
        if (!parts[0] || parts[0].length > 3 || !parts.slice(1).every(p=>p.length===3)) return {value:null,reason:'Invalid repeated thousands separator'};
        if (format==='EU' && sep!=='.' || format==='US' && sep!==',' || format==='auto') {
          if (format==='auto') return {value:null,reason:'Ambiguous thousands separator; choose EU or US number format.'};
          return {value:null,reason:'Invalid thousands separator for selected format'};
        }
        s = parts.join('');
      }
    }
    if (!/^\d+(?:\.\d{1,4})?$/.test(s)) return {value:null,reason:'Invalid number format'};
    const valueNum = Number(s);
    if (!Number.isFinite(valueNum)) return {value:null,reason:'Number is too large'};
    return {value:valueNum,reason:''};
  }
  function numeric(value, format='auto') {return numberDetails(value,format).value;}
  function cellCurrency(value) {
    const s = String(value||'');
    const found = [(/(?:\bEUR\b|€)/i).test(s)?'EUR':null, (/(?:\bUSD\b|\$)/i).test(s)?'USD':null, (/(?:\bGBP\b|£)/i).test(s)?'GBP':null].filter(Boolean);
    return new Set(found).size === 1 ? found[0] : found.length ? 'mixed' : '';
  }
  function indexRows(data, map, label, options={}) {
    if (!data || !map || !data.headers.includes(map.sku) || !data.headers.includes(map.price) || map.sku===map.price) throw Error('Choose separate, valid SKU and price columns for '+label+'.');
    if (map.pack && !data.headers.includes(map.pack)) throw Error('Choose a valid pack-quantity column for '+label+'.');
    if (map.unit && !data.headers.includes(map.unit)) throw Error('Choose a valid unit column for '+label+'.');
    const indexed = new Map(), errors=[], seen=new Map();
    data.rows.forEach((row,i)=> {
      const line = data.rowNumbers ? data.rowNumbers[i] : i+2;
      const sku = String(row[map.sku]||'').trim();
      if (!sku) {errors.push(label+' line '+line+': missing SKU. This record cannot be matched.'); return;}
      const rawPrice = row[map.price], parsed = numberDetails(rawPrice,options.numberFormat||'auto');
      const price = parsed.value, packValue = map.pack ? numberDetails(row[map.pack],options.numberFormat||'auto') : {value:null,reason:''};
      const pack = map.pack ? packValue.value : null;
      const unit = map.unit ? String(row[map.unit]||'').trim().toLowerCase() : '';
      let reason = parsed.reason;
      if (map.pack && (pack===null || pack<=0 || !Number.isInteger(pack))) reason += (reason?'; ':'')+'Invalid positive whole-number pack quantity';
      if (map.unit && !unit) reason += (reason?'; ':'')+'Missing unit label';
      const currency = cellCurrency(rawPrice);
      if (currency === 'mixed' || currency && options.currency && options.currency!=='unknown' && options.currency!==currency) reason += (reason?'; ':'')+'Currency marker conflicts with selected '+options.currency;
      const rec = {sku,price,name:map.name?String(row[map.name]||'').trim():'',raw:row,line,pack,unit,currency,reason};
      if (seen.has(sku)) {
        const first = seen.get(sku);
        first.duplicates = true;
        first.reason = 'Duplicate SKU appears on multiple '+label.toLowerCase()+' rows';
        rec.duplicates = true; rec.reason = first.reason;
        errors.push(label+' line '+line+': duplicate SKU "'+sku+'" (first at line '+first.line+'). All occurrences require review.');
      } else seen.set(sku,rec);
      if (reason) errors.push(label+' line '+line+' SKU "'+sku+'": '+reason+(/[.!?]$/.test(reason)?'':'.'));
      if (!indexed.has(sku)) indexed.set(sku,rec);
    });
    return {indexed,errors,seen};
  }
  function compare(oldData,newData,oldMap,newMap,threshold=10, options={}) {
    if (!Number.isFinite(Number(threshold)) || Number(threshold)<0 || Number(threshold)>100000) throw Error('Threshold must be between 0 and 100000 percent.');
    const o={oldCurrency:options.oldCurrency||'unknown',newCurrency:options.newCurrency||'unknown',oldBasis:options.oldBasis||'unknown',newBasis:options.newBasis||'unknown',numberFormat:options.numberFormat||'auto'};
    if (o.oldCurrency!=='unknown' && o.newCurrency!=='unknown' && o.oldCurrency!==o.newCurrency) throw Error('Currencies differ. Convert into the same currency before comparing.');
    if (o.oldBasis!=='unknown' && o.newBasis!=='unknown' && o.oldBasis!==o.newBasis) throw Error('Price bases differ. Use the same unit/pack pricing basis.');
    if (Boolean(oldMap.pack)!==Boolean(newMap.pack)) throw Error('Choose pack quantity columns for both files, or neither.');
    if (Boolean(oldMap.unit)!==Boolean(newMap.unit)) throw Error('Choose unit columns for both files, or neither.');
    const a=indexRows(oldData,oldMap,'Old',{currency:o.oldCurrency,numberFormat:o.numberFormat});
    const b=indexRows(newData,newMap,'New',{currency:o.newCurrency,numberFormat:o.numberFormat});
    const all=new Set([...a.indexed.keys(),...b.indexed.keys()]);
    let rows=[];
    for (const sku of all) {
      const prev=a.indexed.get(sku),next=b.indexed.get(sku);
      const name=(next&&next.name)||(prev&&prev.name)||'';
      const oldPrice=prev?prev.price:null,newPrice=next?next.price:null;
      let status='',pct=null,delta=null,note='';
      if (prev&&prev.duplicates || next&&next.duplicates) {status='Review';note='Duplicate SKU: at least one source contains repeated identifiers';}
      else if (prev&&prev.reason || next&&next.reason) {status='Review';note=[prev&&prev.reason,next&&next.reason].filter(Boolean).join('; ');}
      else if (prev && next && (prev.currency&&next.currency&&prev.currency!==next.currency)) {status='Review';note='Different currency markers in price cells';}
      else if (prev && next && oldMap.unit && prev.unit!==next.unit) {status='Review';note='Unit of measure changed ('+prev.unit+' to '+next.unit+'); verify conversion';}
      else if (!prev) status='Added';
      else if (!next) status='Removed';
      else {
        const convertPerUnit = Boolean(oldMap.pack && o.oldBasis === 'pack' && o.newBasis === 'pack');
        const normalizedOld = convertPerUnit ? prev.price/prev.pack : prev.price;
        const normalizedNew = convertPerUnit ? next.price/next.pack : next.price;
        delta = normalizedNew-normalizedOld;
        pct = normalizedOld === 0 ? normalizedNew === 0 ? 0 : null : delta/normalizedOld*100;
        if (oldMap.pack && prev.pack!==next.pack) {status='Pack changed';note=convertPerUnit ? 'Pack quantity changed; price difference shown per unit and requires review' : 'Pack quantity changed; price basis not confirmed as per pack, so change percentage is not comparable';if (!convertPerUnit) {pct=null;delta=null;}}
        else if (pct === null) {status='Review';note='Cannot calculate a percentage from a zero original price';}
        else if (Math.abs(delta)<1e-10) status='Unchanged';
        else status=Math.abs(pct)>=Number(threshold)?'Large change':'Changed';
      }
      rows.push({sku,name,status,oldPrice,newPrice,delta,pct,oldPack:prev?prev.pack:null,newPack:next?next.pack:null,oldUnit:prev?prev.unit:'',newUnit:next?next.unit:'',note,oldLine:prev?prev.line:null,newLine:next?next.line:null});
    }
    const order={'Review':0,'Pack changed':1,'Large change':2,'Removed':3,'Added':4,'Changed':5,'Unchanged':6};
    rows.sort((a,b)=>order[a.status]-order[b.status] || a.sku.localeCompare(b.sku,undefined,{numeric:false}));
    const errors=[...a.errors,...b.errors];
    if (o.oldCurrency==='unknown'||o.newCurrency==='unknown') errors.unshift('Currency not confirmed for both catalogs; verify before importing changes.');
    if (o.oldBasis==='unknown'||o.newBasis==='unknown') errors.unshift('Price basis not confirmed for both catalogs; verify per-item/per-pack interpretation.');
    return {rows,errors,summary:{total:rows.length,changed:rows.filter(r=>['Changed','Large change'].includes(r.status)).length,large:rows.filter(r=>r.status==='Large change').length,added:rows.filter(r=>r.status==='Added').length,removed:rows.filter(r=>r.status==='Removed').length,unchanged:rows.filter(r=>r.status==='Unchanged').length,review:rows.filter(r=>r.status==='Review').length,packChanged:rows.filter(r=>r.status==='Pack changed').length}};
  }
  const CSV_COLUMNS = ['sku','name','status','oldPrice','newPrice','delta','pct','oldPack','newPack','oldUnit','newUnit','note','oldLine','newLine'];
  function quoteCSV(value) {
    let s=String(value==null?'':value);
    // Prevent Excel/LibreOffice interpreting untrusted text as spreadsheet formulas.
    if (/^[\s\u0000-\u001f]*[=+@\-]/.test(s) && !/^-\d+(?:\.\d+)?$/.test(s)) s="'"+s;
    return '"'+s.replace(/"/g,'""')+'"';
  }
  function csv(rows) {return [CSV_COLUMNS.join(','),...rows.map(r=>CSV_COLUMNS.map(k=>quoteCSV(r[k])).join(','))].join('\r\n')+'\r\n';}
  function decodeBuffer(buffer, option='auto') {
    const bytes = new Uint8Array(buffer), bomLE=bytes[0]===255&&bytes[1]===254,bomBE=bytes[0]===254&&bytes[1]===255,bom8=bytes[0]===239&&bytes[1]===187&&bytes[2]===191;
    let encoding=option==='auto' ? bomLE?'utf-16le':bomBE?'utf-16be':'utf-8' : option;
    if (!['utf-8','utf-16le','utf-16be','windows-1252'].includes(encoding)) throw Error('Unsupported encoding selected.');
    let text,warning='';
    try {text=new TextDecoder(encoding,{fatal:true}).decode(bytes);} catch(error) {
      if (option!=='auto') throw Error('Cannot decode selected encoding '+encoding+'.');
      encoding='windows-1252'; text=new TextDecoder(encoding).decode(bytes);
      warning='UTF-8 decoding failed; used Windows-1252 fallback. Check accented characters before continuing.';
    }
    if (!bom8 && option==='auto' && !bomLE && !bomBE && text.includes('\uFFFD')) warning='Some characters could not be decoded; verify the file encoding.';
    return {text,encoding,warning};
  }
  return {parseCSV,detectDelimiter,numeric,numberDetails,indexRows,compare,csv,quoteCSV,decodeBuffer};
});
