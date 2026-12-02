import {EDITION, SERVICE_LIMITS, MOTOR_DEVICE_FACTORS, cableSizing, breakerSizing, voltageDrop, grounding, motorCircuit, powerFactor} from "./core.js";
import {currentUser,signIn,signUp,signOut,saveCloud,listCloud,deleteCloud} from "./account.js";

const tools = [
  {id:"cable",title:"ขนาดสายไฟ",english:"Cable Sizing",summary:"เลือกหน้าตัดจากพิกัดกระแสหลังปรับอุณหภูมิและการรวมกลุ่ม"},
  {id:"breaker",title:"เบรกเกอร์",english:"Breaker Sizing",summary:"ตรวจ Ib ≤ In ≤ Iz และพิกัดตัดกระแส"},
  {id:"voltage",title:"แรงดันตก",english:"Voltage Drop",summary:"คำนวณจาก R ที่อุณหภูมิใช้งาน, X และ PF"},
  {id:"grounding",title:"สายดินและหลักดิน",english:"Grounding Earthing",summary:"ตรวจสายดินของบริภัณฑ์และสายต่อหลักดิน"},
  {id:"motor",title:"วงจรมอเตอร์",english:"Motor Circuit",summary:"คำนวณ FLC, สายป้อน, โอเวอร์โหลด และค่าขั้นต้นของการป้องกัน"},
  {id:"pf",title:"ปรับปรุงเพาเวอร์แฟกเตอร์",english:"Power Factor Correction",summary:"เลือก kvar และจำนวนสเต็ปพร้อมสายป้อน"},
];
const app = document.querySelector("#app");
const number = (value, digits=2) => Number(value).toLocaleString("th-TH", {maximumFractionDigits:digits});
const areaText = (value, unit) => unit === "US"
  ? `${number(Number(value)*1.973525241,2)} kcmil (${number(value)} mm²)`
  : `${number(value)} mm²`;
const resistanceText = (value, unit) => unit === "US"
  ? `${number(Number(value)*1.609344,4)} Ω/mi`
  : `${number(value,4)} Ω/km`;
const unitKinds = {
  cable:{temperature:"temperature",length:"length"},
  breaker:{size:"area"},
  voltage:{length:"length",temperature:"temperature",reactance:"reactance"},
  grounding:{circuitSize:"area",serviceSize:"area",rodLength:"length",rodDiameter:"diameter",resistivity:"resistivity"},
  motor:{power:"power",temperature:"temperature"},
  pf:{temperature:"temperature"},
};
const unitConversions = {
  length:3.280839895,
  area:1.973525241,
  diameter:1/25.4,
  resistivity:3.280839895,
  reactance:1.609344,
  power:1/0.745699872,
};
const control=(form,name)=>form.elements.namedItem(name);
function convertUnit(value,kind,toUS) {
  const numberValue=Number(value);
  if(kind==="temperature")return toUS ? numberValue*9/5+32 : (numberValue-32)*5/9;
  return toUS ? numberValue*unitConversions[kind] : numberValue/unitConversions[kind];
}
function updateUnitFields(form,id,toUS) {
  for(const [name,kind] of Object.entries(unitKinds[id])) {
    const input=control(form,name);
    if(!input)continue;
    if(input.value!=="")input.value=Number(convertUnit(input.value,kind,toUS).toFixed(5));
    const label=input.closest("label").querySelector("span");
    if(!label.dataset.si)label.dataset.si=label.textContent;
    label.textContent=toUS ? label.dataset.si
      .replace("(°C)","(°F)").replace("(mm²)","(kcmil)")
      .replace("(m)","(ft)").replace("(mm)","(in)")
      .replace("(Ω·m)","(Ω·ft)").replace("(Ω/km)","(Ω/mi)")
      .replace("(kW)","(hp)") : label.dataset.si;
  }
  if(id==="voltage") {
    for(const option of control(form,"size").options){
      if(!option.dataset.si)option.dataset.si=option.textContent;
      option.textContent=toUS ? areaText(option.value,"US") : option.dataset.si;
    }
  }
}
function canonicalInput(form,id,unit) {
  const input=Object.fromEntries(new FormData(form));
  if(unit==="US") for(const [name,kind] of Object.entries(unitKinds[id])) {
    if(input[name]!=="" && input[name]!==undefined) {
      const converted=Number(convertUnit(input[name],kind,false).toFixed(6));
      const standard=kind==="area" ? data.cable_sizes.find(size=>Math.abs(Number(size)-converted)<0.005) : null;
      input[name]=standard ?? converted;
    }
  }
  input.checkDrop=control(form,"checkDrop")?.checked||false;
  input.checkThermal=control(form,"checkThermal")?.checked||false;
  input.checkRod=control(form,"checkRod")?.checked||false;
  input.motorCircuit=control(form,"motorCircuit")?.checked||false;
  return input;
}
const escapeHtml = value => String(value).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const field = (name,label,value,step="any") => `<label><span>${label}</span><input type="number" name="${name}" value="${value}" step="${step}" required></label>`;
const textField = (name,label) => `<label><span>${label}</span><input type="text" name="${name}" value=""></label>`;
const select = (name,label,options,selected) => `<label><span>${label}</span><select name="${name}">${options.map(([value,text]) => `<option value="${escapeHtml(value)}" ${String(value)===String(selected)?"selected":""}>${escapeHtml(text)}</option>`).join("")}</select></label>`;
const check = (name,label) => `<label class="check"><input type="checkbox" name="${name}"><span>${label}</span></label>`;
const sizes = [];
let data;
let latest = null;
let pendingRecord = null;

const phase = (value=3) => select("phase","ระบบ",[[1,"1 เฟส"],[3,"3 เฟส"]],value);
const commonCable = () => [
  select("type","ชนิดสาย",data.cable_types.filter(row=>row.material==="copper" && row.vd_ok).map(row=>[row.name,row.name]),"IEC 01 (THW)"),
  select("group","กลุ่มติดตั้ง",data.groups.map(row=>[row.id,`${row.id} · ${row.title}`]),"G2"),
  select("cores","จำนวนแกน",[["singleCore","แกนเดี่ยว"],["multiCore","หลายแกน"]],"singleCore"),
  field("temperature","อุณหภูมิแวดล้อม (°C)",40),
  field("circuits","วงจรที่ติดตั้งร่วมกัน",1,1),
].join("");

function formFields(id) {
  if (id==="cable") return phase()+field("current","กระแสออกแบบ Ib (A)",100)+commonCable()+
    select("trayCount","จำนวนรางเคเบิล (เฉพาะกลุ่ม 7)",[[1,"1 ราง"],[2,"2 ราง"],[3,"3 ราง"]],1)+
    check("checkDrop","ตรวจแรงดันตกพร้อมเลือกขนาดสาย")+
    field("voltage","แรงดัน (V)",400)+field("length","ความยาวทางเดียว (m)",50)+
    field("pf","เพาเวอร์แฟกเตอร์",0.85)+field("limit","ขีดจำกัดแรงดันตก (%)",5);
  if (id==="breaker") return phase()+field("ib","กระแสออกแบบ Ib (A)",100)+field("iz","พิกัดกระแสสาย Iz (A)",117)+
    field("size","หน้าตัดสายทองแดง (mm²)",50)+
    select("circuit","ประเภทวงจร",[["branch","วงจรย่อย"],["feeder","สายป้อน"],["multioutlet","วงจรหลายเต้ารับ"],["service","จุดรับไฟ"]],"branch")+
    field("fault","กระแสลัดวงจรที่จุดติดตั้ง (kA)",6)+field("capacity","พิกัดตัดกระแส (kA)",10)+
    select("utility","การไฟฟ้า",[["MEA","MEA"],["PEA","PEA"]],"MEA")+
    select("meter","มิเตอร์",[["5(15)","5(15) A"],["15(45)","15(45) A"],["30(100)","30(100) A"],["50(150)","50(150) A"],["5(100)","5(100) A"],["200","200 A"],["400","400 A"]],"30(100)");
  if (id==="voltage") return phase()+field("voltage","แรงดัน (V)",400)+field("current","กระแส (A)",50)+
    field("pf","เพาเวอร์แฟกเตอร์",0.85)+
    select("material","ตัวนำ",[["copper","ทองแดง"],["aluminium","อะลูมิเนียม"]],"copper")+
    select("size","หน้าตัดสาย (mm²)",sizes.map(size=>[size,`${size} mm²`]),16)+
    field("length","ความยาวทางเดียว (m)",100)+field("temperature","อุณหภูมิตัวนำ (°C)",70)+
    field("reactance","รีแอกแตนซ์ X (Ω/km)",0.08)+field("limit","ขีดจำกัด (%)",5);
  if (id==="grounding") return field("rating","พิกัดเบรกเกอร์ (A)",100)+
    field("circuitSize","ขนาดสายวงจร (mm²)",50)+field("serviceSize","ขนาดสายประธานต่อชุด (mm²)",240)+
    field("sets","ชุดขนานต่อเฟส",1,1)+check("motorCircuit","วงจรมอเตอร์ ให้ใช้พิกัดโอเวอร์โหลดเลือกสายดิน")+
    field("overloadRating","พิกัดโอเวอร์โหลด (A)",80)+
    check("checkThermal","ตรวจความร้อนเมื่อเกิดกระแสผิดพร่อง")+
    field("fault","กระแสผิดพร่อง (A)",10000)+field("time","เวลาตัด (s)",0.2)+field("k","ค่า k",115)+
    check("checkRod","ประเมินความต้านทานหลักดินเดี่ยว")+
    field("resistivity","ความต้านทานจำเพาะดิน (Ω·m)",100)+
    field("rodLength","ความยาวหลักดิน (m)",2.4)+
    field("rodDiameter","เส้นผ่านศูนย์กลางหลักดิน (mm)",16);
  if (id==="motor") return field("power","กำลังขาออก (kW)",22)+field("voltage","แรงดันพิกัด (V)",400)+
    field("flc","FLC จากป้ายพิกัด (A), 0 เพื่อคำนวณ",0)+field("efficiency","ประสิทธิภาพ (0–1)",0.9)+
    field("pf","เพาเวอร์แฟกเตอร์ (มอเตอร์ DC ไม่ใช้)",0.85)+select("start","วิธีสตาร์ต",[["dol","DOL"],["star-delta","Star–Delta เฉพาะ 3 เฟส"]],"dol")+
    textField("otherMotors","FLC มอเตอร์อื่น (A) คั่นด้วยจุลภาค")+
    field("overloadFactor","ตัวคูณตั้งโอเวอร์โหลด",1.25)+
    select("motorType","ชนิดมอเตอร์",[["singlePhase","AC 1 เฟส"],["polyphase","AC หลายเฟสทั่วไป"],["cage","โรเตอร์กรงกระรอก"],["synchronous","ซิงโครนัส"],["wound","โรเตอร์พันขดลวด"],["dc","DC แรงดันคงที่"]],"polyphase")+
    select("deviceType","อุปกรณ์ป้องกันลัดวงจร",[["fastFuse","ฟิวส์เร็ว"],["slowFuse","ฟิวส์หน่วงเวลา"],["instantBreaker","เบรกเกอร์ปลดทันที"],["inverseBreaker","เบรกเกอร์ผกผันเวลา"]],"inverseBreaker")+commonCable();
  return field("power","กำลังไฟฟ้า (kW)",100)+field("voltage","แรงดัน 3 เฟส (V)",400)+
    field("before","PF เดิม",0.72)+field("target","PF เป้าหมาย",0.95)+field("step","ขนาดต่อสเต็ป (kvar)",50)+
    select("detuning","รีแอกเตอร์",[["0","ไม่ใช้"],["7","7%"],["14","14%"]],"0")+
    field("capacitorVoltage","พิกัดแรงดันคาปาซิเตอร์ (V)",440)+
    field("multiplier","ตัวคูณกระแสสายและสวิตช์",1.35)+
    field("penaltyRate","อัตราค่า PF (บาท/kvar), 0 เพื่อข้าม",0)+
    select("type","ชนิดสาย",data.cable_types.filter(row=>row.material==="copper").map(row=>[row.name,row.name]),"IEC 01 (THW)")+
    select("group","กลุ่มติดตั้ง",data.groups.map(row=>[row.id,`${row.id} · ${row.title}`]),"G2")+
    select("cores","จำนวนแกน",[["singleCore","แกนเดี่ยว"],["multiCore","หลายแกน"]],"singleCore")+
    field("temperature","อุณหภูมิแวดล้อม (°C)",40);
}

function row(label,value) { return `<tr><th scope="row">${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`; }
function table(rows) { return `<table class="facts"><tbody>${rows.map(([a,b])=>row(a,b)).join("")}</tbody></table>`; }

function resultHtml(id,result,unit="SI") {
  let answer, rows, extra="", status="คำนวณแล้ว", statusClass="ok";
  if (id==="cable") {
    answer=areaText(result.size,unit);
    rows=[["Ib",`${number(result.current)} A`],["ตาราง",result.table],["It",`${number(result.it)} A`],
      ["Ca",number(result.ca,3)],["Cg",number(result.cg,3)],["Iz = It × Ca × Cg",`${number(result.iz)} A`]];
    if(result.trayCount)rows.push(["จำนวนรางเคเบิล",`${result.trayCount} ราง`]);
    if (result.drop) rows.push(["แรงดันตก",`${number(result.drop.percent)} % · ผ่าน`]);
    const carry = new URLSearchParams({ib:result.current,iz:result.iz,size:result.size});
    extra=`<a class="button" href="#breaker?${carry}">ส่งค่าไปเลือกเบรกเกอร์</a>`;
  } else if (id==="breaker") {
    answer=`${number(result.rating)} A`;
    rows=[["Ib",`${number(result.ib)} A`],["In",`${number(result.rating)} A`],["Iz",`${number(result.iz)} A`],
      ["สาย",areaText(result.size,unit)],
      ["พิกัดตัดกระแส",`${number(result.capacity)} kA ≥ ${number(result.fault)} kA`]];
  } else if (id==="voltage") {
    answer=`${number(result.percent)} %`;
    if(!result.pass){status=`เกินเกณฑ์ ${number(result.percent-result.limit)} จุดเปอร์เซ็นต์`;statusClass="error";}
    rows=[["แรงดันตก",`${number(result.volts)} V`],["R20",resistanceText(result.resistance20,unit)],
      [`R ที่ ${unit==="US"?number(result.temperature*9/5+32)+"°F":number(result.temperature)+"°C"}`,resistanceText(result.resistance,unit)],["X",resistanceText(result.reactance,unit)],
      ["ขีดจำกัด",`${number(result.limit)} %`],["สถานะ",result.pass?"ผ่าน":"เกินเกณฑ์"],
      ["ขนาดเล็กสุดที่ผ่านแรงดันตก",result.minimumSize?areaText(result.minimumSize,unit):"ไม่มีในชุดข้อมูล"]];
  } else if (id==="grounding") {
    answer=areaText(result.equipmentSize,unit);
    if(result.thermal && !result.thermal.pass){status="สายดินไม่ผ่านการตรวจความร้อน";statusClass="error";}
    rows=[["สายดินของบริภัณฑ์",areaText(result.equipmentSize,unit)],["สายต่อหลักดิน",areaText(result.electrodeSize,unit)],
      ["ขนาดสายประธานเทียบตาราง",areaText(result.effectiveServiceSize,unit)]];
    if (result.thermal) rows.push(["ขั้นต่ำจาก I√t/k",`${areaText(result.thermal.required,unit)} · ${result.thermal.pass?"ผ่าน":"ไม่ผ่าน"}`]);
    if (result.rod) rows.push(["หลักดินเดี่ยว (ประมาณ)",`${number(result.rod.ohms)} Ω · ${result.rod.pass?"ไม่เกิน 5 Ω":"เกิน 5 Ω"}`]);
  } else if (id==="motor") {
    answer=areaText(result.cable.size,unit);
    status="คำนวณตามตาราง 6-3 · ตรวจพิกัดมาตรฐานของอุปกรณ์ก่อนเลือกติดตั้ง";
    rows=[["ระบบ",result.motorType==="dc"?"DC":`${result.phase} เฟส`],["FLC",`${number(result.flc)} A`],["กระแสเลือกสาย 1.25 × FLC",`${number(result.conductorCurrent)} A`],
      ["Iz",`${number(result.cable.iz)} A`],["โอเวอร์โหลดตามตัวคูณ",`${number(result.relay)} A`],
      ["ตัวคูณอุปกรณ์ป้องกัน ตาราง 6-3",`${number(result.protectionFactor*100)}% FLC`],
      ["เพดานอุปกรณ์ป้องกัน",`${number(result.maxShortCircuitDevice)} A`],
      ["พิกัดมาตรฐานไม่เกินเพดาน",result.conservativeDevice?`${number(result.conservativeDevice)} A`:"ไม่มีในชุดข้อมูล"],
      ["พิกัดมาตรฐานถัดไป · ตรวจข้อ 6.3.21",result.nextStandardDevice?`${number(result.nextStandardDevice)} A`:"ไม่มีในชุดข้อมูล"]];
    if (result.starLeadCurrent) rows.push(["กระแสสายสตาร์–เดลตา",`${number(result.starLeadCurrent)} A`]);
    if (result.starLeadCable) rows.push(["สายสตาร์–เดลตา",areaText(result.starLeadCable.size,unit)]);
    if (result.otherMotors.length) rows.push(["มอเตอร์เพิ่มเติม",`${result.otherMotors.length} ตัว`]);
  } else {
    answer=`${number(result.installed)} kvar`;
    if(!result.voltagePass){status="พิกัดแรงดันคาปาซิเตอร์ที่เลือกต่ำเกิน";statusClass="error";}
    rows=[["Qc ที่คำนวณ",`${number(result.required)} kvar`],["จำนวนสเต็ป",`${result.steps}`],
      ["PF หลังปรับ",`${number(result.actual,4)} ${result.leading?"นำ":"ตาม"}`],
      ["กระแสออกแบบสาย 135%",`${number(result.designCurrent)} A`],
      ["สายป้อน",result.cable?areaText(result.cable.size,unit):"ไม่ต้องติดตั้ง"],
      ["พิกัดสวิตช์ขั้นต้น",result.switchRating?`${number(result.switchRating)} A`:"ไม่มีพิกัดในชุดข้อมูล"]];
    rows.push(["แรงดันคาปาซิเตอร์ที่ต้องรองรับ",`${number(result.capacitorVoltage)} V · ${result.voltagePass?"ผ่าน":"พิกัดที่เลือกต่ำเกิน"}`]);
    if(result.penaltyRate>0) rows.push(["ค่า PF ก่อน/หลัง (ประมาณ)",`${number(result.chargeBefore)} / ${number(result.chargeAfter)} บาทต่อเดือน`],
      ["ประหยัด (ประมาณ)",`${number(result.savings)} บาทต่อเดือน`]);
  }
  const reference={cable:"ampacity",breaker:"breaker-ratings",voltage:"resistance",
    grounding:"earthing",motor:"motor-protection",pf:"factors"}[id];
  return `<p class="${statusClass}">${status}</p><strong class="answer">${answer}</strong>${table(rows)}
    <p class="source">ที่มา ${escapeHtml(result.source)} · <a href="#data/${reference}">เปิดตารางข้อมูล</a></p>${extra}`;
}

function pageHeading(title,description) { return `<h1>${title}</h1><p class="lede">${description}</p>`; }
function cards() { return `<div class="grid">${tools.map(item=>`<a class="card" href="#${item.id}"><h3>${item.title}</h3><p>${item.summary}</p></a>`).join("")}</div>`; }
function renderHome() {
  app.innerHTML=`<section class="hero"><h1>เครื่องคำนวณออกแบบระบบไฟฟ้า</h1>
    <p>คำนวณสายไฟ เบรกเกอร์ แรงดันตก สายดิน วงจรมอเตอร์ และการปรับปรุงเพาเวอร์แฟกเตอร์ พร้อมตารางอ้างอิง</p>
    <a href="#calculators">เริ่มคำนวณ</a></section>
    <div class="section-head"><h2>เครื่องคำนวณ</h2></div>${cards()}
    <p class="notice">ชุดข้อมูลอ้างอิงที่ใช้คำนวณในหน้านี้เป็น ${EDITION} โปรดตรวจฉบับมาตรฐานที่โครงการกำหนด</p>`;
}
function renderCalculators() {
  app.innerHTML=pageHeading("เครื่องคำนวณ","เลือกเครื่องมือจากชื่อไทยหรือคำอังกฤษ")+
    '<div class="toolbar"><input id="search" type="search" placeholder="ค้นหาเครื่องมือ" aria-label="ค้นหาเครื่องมือ"></div><div id="cards"></div>';
  const search=document.querySelector("#search");
  const draw=()=>{const q=search.value.toLowerCase();document.querySelector("#cards").innerHTML=
    `<div class="grid">${tools.filter(item=>(item.title+item.english+item.summary+item.id).toLowerCase().includes(q)).map(item=>
      `<a class="card" href="#${item.id}"><h3>${item.title}</h3><p>${item.summary}</p></a>`).join("")}</div>`;};
  search.addEventListener("input",draw);draw();
}
function renderCalculator(id) {
  latest=null;
  let unit="SI";
  const tool=tools.find(item=>item.id===id);
  app.innerHTML=`<div class="section-head"><a href="#calculators">← เครื่องคำนวณทั้งหมด</a></div>${pageHeading(tool.title,tool.summary)}
    <div class="work"><section class="panel"><h2>ข้อมูลวงจร</h2><form id="calc-form">${formFields(id)}
    <div class="actions"><button type="submit">คำนวณ</button><button class="secondary" type="reset">คืนค่าเริ่มต้น</button>
      <button class="secondary" type="button" id="units" aria-label="สลับระบบหน่วย">หน่วย SI · เปลี่ยนเป็น US</button>
      <button class="secondary" type="button" id="save" disabled>บันทึกในบัญชี</button>
      <button class="secondary" type="button" id="print" disabled>พิมพ์ / PDF</button></div></form></section>
    <section class="panel result" aria-live="polite"><h2>ผลคำนวณ</h2><div id="result">กรอกข้อมูลแล้วกดคำนวณ</div></section></div>`;
  const form=document.querySelector("#calc-form");
  const params=new URLSearchParams(location.hash.split("?")[1]||"");
  for (const key of ["ib","iz","size"]) if(params.has(key) && control(form,key)) control(form,key).value=params.get(key);
  const output=document.querySelector("#result");
  const save=document.querySelector("#save");
  const print=document.querySelector("#print");
  const units=document.querySelector("#units");
  units.addEventListener("click",()=>{
    const toUS=unit==="SI";
    updateUnitFields(form,id,toUS);
    unit=toUS?"US":"SI";
    units.textContent=toUS?"หน่วย US · เปลี่ยนเป็น SI":"หน่วย SI · เปลี่ยนเป็น US";
    latest=null;
    output.textContent="เปลี่ยนหน่วยแล้ว กดคำนวณใหม่";
    save.disabled=true;print.disabled=true;
  });
  form.addEventListener("input",()=>{if(latest){latest=null;output.textContent="ข้อมูลเปลี่ยนแล้ว กดคำนวณใหม่";save.disabled=true;print.disabled=true;}});
  form.addEventListener("reset",()=>{setTimeout(()=>{
    if(unit==="US")updateUnitFields(form,id,true);
    latest=null;output.textContent="กรอกข้อมูลแล้วกดคำนวณ";save.disabled=true;print.disabled=true;
  },0);});
  form.addEventListener("submit",event=>{
    event.preventDefault();
    const input=canonicalInput(form,id,unit);
    try {
      const method={cable:cableSizing,breaker:breakerSizing,voltage:voltageDrop,
        grounding,motor:motorCircuit,pf:powerFactor}[id];
      const result=method(input,data);
      latest={id,input,result,unitSystem:unit,edition:EDITION,savedAt:new Date().toISOString()};
      output.innerHTML=resultHtml(id,result,unit);
      save.disabled=false;print.disabled=false;
    } catch(error) {
      latest=null;output.innerHTML=`<p class="error">${escapeHtml(error.message)}</p>`;
      save.disabled=true;print.disabled=true;
    }
  });
  save.addEventListener("click",async()=>{
    if(!latest)return;
    try {
      const user=await currentUser();
      if(!user){pendingRecord=latest;location.hash="account";return;}
      await saveCloud(latest);
      save.textContent="บันทึกแล้ว";
    } catch(error) { output.insertAdjacentHTML("beforeend",`<p class="error">${escapeHtml(error.message)}</p>`); }
  });
  print.addEventListener("click",()=>{if(latest)window.print();});
}
async function renderSaved() {
  app.innerHTML=pageHeading("รายการที่บันทึก","กำลังโหลดข้อมูลในบัญชี…");
  let entries;
  try {
    const user=await currentUser();
    if(!user){location.hash="account";return;}
    entries=(await listCloud()).records;
  } catch(error){app.innerHTML=`<p class="error">${escapeHtml(error.message)}</p>`;return;}
  if(location.hash!=="#saved")return;
  const records=entries.map(entry=>entry.record);
  let localRecords=[];
  try {localRecords=JSON.parse(localStorage.getItem("electrical-suite-records")||"[]");}catch{}
  app.innerHTML=pageHeading("รายการที่บันทึก","ข้อมูลในบัญชีของคุณ เปิดจากอุปกรณ์อื่นได้หลังเข้าสู่ระบบ")+
    (localRecords.length?`<p class="notice">พบรายการเดิมในเบราว์เซอร์ ${localRecords.length} รายการ <button id="import-local" type="button">นำเข้าไปยังบัญชี</button></p>`:"")+
    (records.length ? `<div class="grid">${records.map((record,index)=>`<div class="card"><button class="saved" data-index="${index}">
      <h3>${escapeHtml(tools.find(t=>t.id===record.id)?.title||record.id)}</h3>
      <p>${escapeHtml(new Date(record.savedAt).toLocaleString("th-TH"))}</p></button>
      <button class="secondary remove-saved" data-index="${index}" type="button">ลบรายการ</button></div>`).join("")}</div>`:"<p>ยังไม่มีรายการที่บันทึก</p>");
  document.querySelectorAll(".saved").forEach(button=>button.addEventListener("click",()=>{
    const record=records[Number(button.dataset.index)];
    history.replaceState(null,"","#"+record.id);
    renderCalculator(record.id);
    const form=document.querySelector("#calc-form");
    for(const [name,value] of Object.entries(record.input)){
      const input=control(form,name);
      if(!input)continue;
      if(input.type==="checkbox")input.checked=Boolean(value);
      else input.value=value;
    }
    if(record.unitSystem==="US")form.querySelector("#units").click();
    form.requestSubmit();
  }));
  document.querySelectorAll(".remove-saved").forEach(button=>button.addEventListener("click",async()=>{
    try{await deleteCloud(entries[Number(button.dataset.index)].id);renderSaved();}
    catch(error){app.insertAdjacentHTML("beforeend",`<p class="error">${escapeHtml(error.message)}</p>`);}
  }));
  document.querySelector("#import-local")?.addEventListener("click",async event=>{
    const button=event.currentTarget;
    button.disabled=true;
    try{
      while(localRecords.length){
        await saveCloud(localRecords[0]);
        localRecords.shift();
        localStorage.setItem("electrical-suite-records",JSON.stringify(localRecords));
      }
      renderSaved();
    }catch(error){app.insertAdjacentHTML("beforeend",`<p class="error">นำเข้าไม่ครบ: ${escapeHtml(error.message)}</p>`);button.disabled=false;}
  });
}
async function renderAccount(){
  app.innerHTML=pageHeading("บัญชีผู้ใช้","กำลังตรวจสถานะบัญชี…");
  try {
    const user=await currentUser();
    if(location.hash!=="#account")return;
    if(user){
      app.innerHTML=pageHeading("บัญชีผู้ใช้",`เข้าสู่ระบบเป็น ${escapeHtml(user.email)}`)+
        '<p><a class="button" href="#saved">เปิดรายการที่บันทึก</a></p><button id="logout" type="button">ออกจากระบบ</button>';
      document.querySelector("#logout").addEventListener("click",async()=>{
        try{await signOut();renderAccount();}catch(error){app.insertAdjacentHTML("beforeend",`<p class="error">${escapeHtml(error.message)}</p>`);}
      });
      return;
    }
    app.innerHTML=pageHeading("บัญชีผู้ใช้","สมัครหรือเข้าสู่ระบบเพื่อบันทึกงานข้ามเครื่อง")+
      `<form id="account-form" class="panel"><label><span>อีเมล</span><input name="email" type="email" autocomplete="email" required></label>
      <label><span>รหัสผ่านอย่างน้อย 12 ตัวอักษร</span><input name="password" type="password" minlength="12" maxlength="128" autocomplete="current-password" required></label>
      <div class="actions"><button type="submit" name="action" value="login">เข้าสู่ระบบ</button>
      <button type="submit" name="action" value="signup" class="secondary">สมัครบัญชี</button></div><p id="account-message" role="status"></p></form>`;
    const form=document.querySelector("#account-form");
    form.addEventListener("submit",async event=>{
      event.preventDefault();
      const button=event.submitter;
      const email=form.elements.email.value,password=form.elements.password.value;
      try{
        await (button.value==="signup"?signUp:signIn)(email,password);
        if(pendingRecord){await saveCloud(pendingRecord);pendingRecord=null;}
        location.hash="saved";
      }catch(error){document.querySelector("#account-message").textContent=error.message;}
    });
  }catch(error){
    const offline=error?.status===503||error?.message?.includes("ไม่สามารถติดต่อระบบบัญชีได้");
    if(offline){
      app.innerHTML=pageHeading("บัญชีผู้ใช้","โหมดออฟไลน์")+
        '<div class="notice">หน้า Public นี้ยังไม่ได้เปิดระบบบัญชีออนไลน์ จึงใช้การบันทึกงานไว้ในเบราว์เซอร์เครื่องนี้ได้</div>'+
        '<p><a class="button" href="#saved">เปิดรายการที่บันทึกในเครื่อง</a></p>';
      return;
    }
    app.innerHTML=`<p class="error">${escapeHtml(error.message)}</p>`;
  }
}
const dataPages=[
  ["cable-types","ชนิดสาย","cable_types",["name","spec","insulation"]],
  ["ampacity","พิกัดกระแสสาย","ampacity",["table","group","spec","cores","phase","size","iz"]],
  ["factors","ตัวคูณปรับค่า","ca_air",["tmin","tmax","pvc70","xlpe90"]],
  ["resistance","ความต้านทานตัวนำ","rx",["material","size","r20","r70","r90","x"]],
  ["breaker-ratings","พิกัดเบรกเกอร์","breakers",["value"]],
  ["service","ข้อจำกัดมิเตอร์ MEA/PEA",null,[]],
  ["earthing","สายดิน","pe_breaker",["breakerRating","earthingSize"]],
  ["motor-protection","การป้องกันมอเตอร์",null,[]],
];
function renderData() {
  app.innerHTML=pageHeading("ข้อมูลไฟฟ้า",`ตารางที่ใช้ร่วมกับเครื่องคำนวณ · ${EDITION}`)+
    `<div class="grid">${dataPages.map(([id,title])=>`<a class="card" href="#data/${id}"><h3>${title}</h3></a>`).join("")}</div>`;
}
function renderDataPage(id) {
  const entry=dataPages.find(item=>item[0]===id);
  if(!entry){renderData();return;}
  const [,title,key,columns]=entry;
  if(id==="factors") {
    const factorTable=(heading,records,keys)=>`<h2>${heading}</h2><div class="table-wrap"><table>
      <thead><tr>${keys.map(value=>`<th>${value}</th>`).join("")}</tr></thead>
      <tbody>${records.map(record=>`<tr>${keys.map(value=>`<td>${escapeHtml(record[value]??"—")}</td>`).join("")}</tr>`).join("")}</tbody>
      </table></div>`;
    app.innerHTML=pageHeading(title,`ใช้ Ca × Cg กับพิกัดกระแส It · ${EDITION}`)+
      factorTable("อุณหภูมิอากาศ ตาราง 5-43",data.ca_air,["tmin","tmax","pvc70","xlpe90"])+
      factorTable("อุณหภูมิใต้ดิน ตาราง 5-44",data.ca_gnd,["tmin","tmax","pvc70","xlpe90"])+
      factorTable("การรวมกลุ่ม",data.cg,["table","group","cores","ncirc","cg"]);
    return;
  }
  if(id==="service") {
    const rows=Object.entries(SERVICE_LIMITS).flatMap(([utility,limits])=>
      limits.map(row=>`<tr><td>${utility}</td><td>${row.meter}</td><td>${row.load??"—"}</td>
      <td>${row.cu??"—"}</td><td>${row.max}</td></tr>`)).join("");
    app.innerHTML=pageHeading(title,`${EDITION} ตาราง 3-4 และ 3-5 · ค่า PEA ตรวจจากขนาดสายและขนาดปรับตั้งเบรกเกอร์`)+
      `<div class="table-wrap"><table><thead><tr><th>การไฟฟ้า</th><th>มิเตอร์ (A)</th>
      <th>โหลดสูงสุด (A)</th><th>สายทองแดงขั้นต่ำ (mm²)</th><th>เบรกเกอร์สูงสุด (A)</th></tr></thead>
      <tbody>${rows}</tbody></table></div>`;
    return;
  }
  if(id==="earthing") {
    const equipment=data.pe_breaker.map(row=>`<tr><td>${escapeHtml(row.breakerRating)}</td><td>${escapeHtml(row.earthingSize)}</td></tr>`).join("");
    const electrode=data.pe_engine.map(row=>`<tr><td>${escapeHtml(row.phaseMin??"—")}</td><td>${escapeHtml(row.phaseMax??"—")}</td><td>${escapeHtml(row.earthingSize)}</td></tr>`).join("");
    app.innerHTML=pageHeading(title,`${EDITION} ตาราง 4-1 และ 4-2`)+
      `<h2>สายต่อหลักดิน · ตาราง 4-1</h2><div class="table-wrap"><table><thead><tr><th>สายประธานตั้งแต่ (mm²)</th><th>ถึง (mm²)</th><th>สายต่อหลักดิน (mm²)</th></tr></thead><tbody>${electrode}</tbody></table></div>`+
      `<h2>สายดินของบริภัณฑ์ · ตาราง 4-2</h2><div class="table-wrap"><table><thead><tr><th>พิกัดอุปกรณ์ป้องกันสูงสุด (A)</th><th>สายดิน (mm²)</th></tr></thead><tbody>${equipment}</tbody></table></div>`;
    return;
  }
  if(id==="motor-protection") {
    const labels={singlePhase:"AC 1 เฟส",polyphase:"AC หลายเฟสทั่วไป",cage:"โรเตอร์กรงกระรอก",synchronous:"ซิงโครนัส",wound:"โรเตอร์พันขดลวด",dc:"DC แรงดันคงที่"};
    const rows=Object.entries(MOTOR_DEVICE_FACTORS).map(([type,factors])=>
      `<tr><td>${labels[type]}</td><td>${factors.fastFuse*100}%</td><td>${factors.slowFuse*100}%</td><td>${factors.instantBreaker*100}%</td><td>${factors.inverseBreaker*100}%</td></tr>`).join("");
    app.innerHTML=pageHeading(title,`${EDITION} ตาราง 6-3 · ค่าสูงสุดเทียบกับ FLC`)+
      `<div class="table-wrap"><table><thead><tr><th>ชนิดมอเตอร์</th><th>ฟิวส์เร็ว</th><th>ฟิวส์หน่วงเวลา</th><th>เบรกเกอร์ปลดทันที</th><th>เบรกเกอร์ผกผันเวลา</th></tr></thead><tbody>${rows}</tbody></table></div>`+
      '<p class="notice">หากค่าคำนวณไม่ตรงพิกัดมาตรฐาน ให้ตรวจข้อ 6.3.21 และเงื่อนไขการสตาร์ตก่อนเลือกอุปกรณ์จริง</p>';
    return;
  }
  const records=key==="breakers"?data.breakers.map(value=>({value})):data[key];
  app.innerHTML=pageHeading(title,`ข้อมูลจากชุดโครงการ ${EDITION}`)+
    '<div class="toolbar"><input id="filter" type="search" placeholder="ค้นหาในตาราง" aria-label="ค้นหาในตาราง"></div><div id="data-table"></div>';
  const input=document.querySelector("#filter");
  const draw=()=>{
    const q=input.value.toLowerCase();
    document.querySelector("#data-table").innerHTML=`<div class="table-wrap"><table><thead><tr>${columns.map(column=>`<th>${escapeHtml(column)}</th>`).join("")}</tr></thead><tbody>${
      records.filter(record=>JSON.stringify(record).toLowerCase().includes(q)).slice(0,250).map(record=>
        `<tr>${columns.map(column=>`<td>${escapeHtml(record[column]??"—")}</td>`).join("")}</tr>`).join("")
    }</tbody></table></div><p class="source">แสดง ${Math.min(250,records.filter(record=>JSON.stringify(record).toLowerCase().includes(q)).length)} จาก ${records.length} แถว ใช้ช่องค้นหาเพื่อกรอง</p>`;
  };
  input.addEventListener("input",draw);draw();
}
function renderStandards() {
  const standards=[
    {name:"วสท. 022001-22 (2564)",agency:"วสท.",category:"การติดตั้ง",scope:"การติดตั้งทางไฟฟ้าสำหรับประเทศไทย",use:"สายไฟ เบรกเกอร์ สายดิน มอเตอร์"},
    {name:"IEC 60364-5-52",agency:"IEC",category:"การติดตั้ง",scope:"ระบบสายและแรงดันตก",use:"แรงดันตก"},
    {name:"IEC 60364-4-43",agency:"IEC",category:"การป้องกัน",scope:"การป้องกันกระแสเกิน",use:"เบรกเกอร์"},
    {name:"IEC 60364-5-54",agency:"IEC",category:"สายดิน",scope:"สายดินและตัวนำป้องกัน",use:"สายดิน"},
    {name:"IEC 60909-0",agency:"IEC",category:"ลัดวงจร",scope:"วิธีคำนวณกระแสลัดวงจร",use:"กระแสลัดวงจรที่ผู้ใช้กรอก"},
    {name:"IEC 60228",agency:"IEC",category:"สายไฟ",scope:"ความต้านทานตัวนำ",use:"แรงดันตก"},
    {name:"IEC 60898-1",agency:"IEC",category:"การป้องกัน",scope:"MCB",use:"เบรกเกอร์"},
    {name:"IEC 60947-2",agency:"IEC",category:"การป้องกัน",scope:"MCCB และ ACB",use:"เบรกเกอร์"},
    {name:"IEC 60502-1",agency:"IEC",category:"สายไฟ",scope:"สายไฟฟ้าแรงต่ำฉนวนอัดรีด",use:"สายไฟ"},
    {name:"มอก. 11-2553",agency:"มอก.",category:"สายไฟ",scope:"สายไฟฟ้าหุ้มฉนวน PVC",use:"ชนิดสาย"},
    {name:"ข้อกำหนด MEA/PEA",agency:"MEA/PEA",category:"จุดรับไฟ",scope:"ขนาดมิเตอร์และข้อกำหนดจุดรับไฟ",use:"เบรกเกอร์จุดรับไฟ"},
    {name:"NFPA 70",agency:"NFPA",category:"การติดตั้ง",scope:"National Electrical Code",use:"ข้อมูลเปรียบเทียบ"},
  ];
  const agencies=[["","ทุกหน่วยงาน"],...[...new Set(standards.map(item=>item.agency))].map(value=>[value,value])];
  const categories=[["","ทุกหมวด"],...[...new Set(standards.map(item=>item.category))].map(value=>[value,value])];
  app.innerHTML=pageHeading("คลังมาตรฐาน","ค้นหาตามเลขมาตรฐาน หน่วยงาน และหัวข้อ")+
    `<div class="toolbar"><input id="standard-search" type="search" placeholder="ค้นหามาตรฐาน" aria-label="ค้นหามาตรฐาน"></div>
    <div class="toolbar">${select("agency","หน่วยงาน",agencies,"")}</div>
    <div class="toolbar">${select("category","หมวดงาน",categories,"")}</div>
    <div id="standard-results"></div>`;
  const search=app.querySelector("#standard-search");
  const agency=app.querySelector('[name="agency"]');
  const category=app.querySelector('[name="category"]');
  const draw=()=>{
    const q=search.value.toLowerCase();
    const shown=standards.filter(item=>
      (!agency.value||item.agency===agency.value) &&
      (!category.value||item.category===category.value) &&
      `${item.name} ${item.scope} ${item.use} ${item.agency}`.toLowerCase().includes(q));
    app.querySelector("#standard-results").innerHTML=`<p>${shown.length} รายการ</p><div class="grid">${shown.map(item=>
      `<div class="card"><h3>${escapeHtml(item.name)}</h3><p>${escapeHtml(item.scope)}</p>
      <p class="source">หน่วยงาน ${escapeHtml(item.agency)} · ใช้กับ ${escapeHtml(item.use)}</p></div>`).join("")}</div>`;
  };
  for(const input of [search,agency,category])input.addEventListener(input===search?"input":"change",draw);
  draw();
}
function render() {
  const path=location.hash.slice(1).split("?")[0]||"home";
  if(path==="home")renderHome();
  else if(path==="calculators")renderCalculators();
  else if(path==="data")renderData();
  else if(path.startsWith("data/"))renderDataPage(path.slice(5));
  else if(path==="standards")renderStandards();
  else if(path==="saved")renderSaved();
  else if(path==="account")renderAccount();
  else if(tools.some(item=>item.id===path))renderCalculator(path);
  else renderHome();
  window.scrollTo(0,0);
}
try {
  const response=await fetch("../data/cable_calc_data.json");
  if(!response.ok)throw new Error("โหลดชุดข้อมูลไม่สำเร็จ");
  data=await response.json();
  sizes.push(...data.cable_sizes.map(Number));
  window.addEventListener("hashchange",render);
  render();
} catch(error) {
  app.innerHTML=`<p class="error">${escapeHtml(error.message)}</p>`;
}
