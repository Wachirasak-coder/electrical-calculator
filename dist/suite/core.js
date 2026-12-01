Attempting to perform the InitializeDefaultDrives operation on the 'FileSystem' provider failed.
// Engineering calculations shared by the six tools and the reference tables.
// The existing repository dataset identifies its rows as EIT 022001-22 (2564).
export const EDITION = "วสท. 022001-22 (2564)";
export const SERVICE_LIMITS = {
  MEA:[
    {meter:"5(15)",max:16,load:10},
    {meter:"15(45)",max:50,load:30},
    {meter:"30(100)",max:100,load:75},
    {meter:"50(150)",max:125,load:100},
    {meter:"200",max:200,load:150},
    {meter:"200",max:250,load:200},
    {meter:"400",max:300,load:250},
    {meter:"400",max:400,load:300},
    {meter:"400",max:500,load:400},
  ],
  PEA:[
    {meter:"5(15)",cu:4,al:10,max:16,phase:1},
    {meter:"15(45)",cu:10,al:25,max:50},
    {meter:"30(100)",cu:35,al:50,max:100},
    {meter:"5(100)",cu:4,al:10,max:16},
    {meter:"5(100)",cu:10,al:25,max:50},
    {meter:"5(100)",cu:35,al:50,max:100},
    {meter:"200",cu:35,al:50,max:125,phase:3},
    {meter:"200",cu:50,al:70,max:160,phase:3},
    {meter:"200",cu:70,al:95,max:200,phase:3},
  ],
};
// วสท. 022001-22 ตาราง 6-3: maximum device rating as a fraction of motor FLC.
export const MOTOR_DEVICE_FACTORS = {
  singlePhase:{fastFuse:3,slowFuse:1.75,instantBreaker:8,inverseBreaker:2.5},
  polyphase:{fastFuse:3,slowFuse:1.75,instantBreaker:8,inverseBreaker:2.5},
  cage:{fastFuse:3,slowFuse:1.75,instantBreaker:8,inverseBreaker:2.5},
  synchronous:{fastFuse:3,slowFuse:1.75,instantBreaker:8,inverseBreaker:2.5},
  wound:{fastFuse:1.5,slowFuse:1.5,instantBreaker:8,inverseBreaker:1.5},
  dc:{fastFuse:1.5,slowFuse:1.5,instantBreaker:2.5,inverseBreaker:1.5},
};
const pvcTables = new Set(["5-20","5-21","5-22","5-23","5-24","5-25","5-26","5-30","5-30A","5-31","5-42"]);
const xlpeTables = new Set(["5-27","5-28","5-29","5-32","5-32A","5-33","5-36","5-37"]);

const positive = (value, label) => {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) throw new Error(`กรอก${label}ให้มากกว่าศูนย์`);
  return number;
};

const finite = (value, label) => {
  const number = Number(value);
  if (!Number.isFinite(number)) throw new Error(`กรอก${label}ให้ถูกต้อง`);
  return number;
};

const fraction = (value, label) => {
  const number = positive(value, label);
  if (number > 1) throw new Error(`${label}ต้องไม่เกิน 1`);
  return number;
};

export function voltageDrop(input, data) {
  const phase = Number(input.phase);
  if (phase !== 1 && phase !== 3) throw new Error("เลือกระบบ 1 หรือ 3 เฟส");
  const voltage = positive(input.voltage, "แรงดัน");
  const current = positive(input.current, "กระแส");
  const length = positive(input.length, "ความยาวสาย");
  const pf = fraction(input.pf, "เพาเวอร์แฟกเตอร์");
  const temperature = finite(input.temperature, "อุณหภูมิ");
  if (temperature < -20 || temperature > 120) throw new Error("อุณหภูมิต้องอยู่ระหว่าง -20 ถึง 120 °C");
  const limit = positive(input.limit, "ขีดจำกัดแรงดันตก");
  const material = input.material === "aluminium" ? "aluminium" : "copper";
  const size = positive(input.size, "หน้าตัดสาย");
  const record = data.rx.find(row => row.material === material && Number(row.size) === size);
  if (!record || !Number.isFinite(Number(record.r20))) throw new Error("ไม่มีค่าความต้านทานสำหรับสายที่เลือก");
  const reactance = input.reactance === "" || input.reactance == null
    ? Number(record.x)
    : finite(input.reactance, "รีแอกแตนซ์");
  if (reactance < 0) throw new Error("รีแอกแตนซ์ต้องไม่ติดลบ");
  const alpha = material === "copper" ? 0.00393 : 0.00403;
  const resistance = Number(record.r20) * (1 + alpha * (temperature - 20));
  const factor = phase === 3 ? Math.sqrt(3) : 2;
  const volts = factor * current * length / 1000 *
    (resistance * pf + reactance * Math.sqrt(1 - pf * pf));
  const percent = volts / voltage * 100;
  const minimum = data.rx.filter(row => row.material === material && Number(row.size) > 0)
    .sort((a,b)=>Number(a.size)-Number(b.size))
    .find(row => {
      const r = Number(row.r20) * (1 + alpha * (temperature - 20));
      const x = input.reactance === "" || input.reactance == null ? Number(row.x) : reactance;
      return Number.isFinite(r) && Number.isFinite(x) &&
        factor * current * length / 1000 *
        (r * pf + x * Math.sqrt(1 - pf * pf)) / voltage * 100 <= limit;
    });
  return {
    phase, voltage, current, length, pf, temperature, material, size,
    resistance20: Number(record.r20), resistance, reactance, volts, percent, limit,
    pass: percent <= limit, minimumSize:minimum ? Number(minimum.size) : null,
    source: "IEC 60228 R20, ค่า X ในชุดข้อมูลโครงการ และสูตร IEC 60364-5-52 Annex G",
  };
}

export function cableSizing(input, data) {
  const phase = Number(input.phase);
  if (phase !== 1 && phase !== 3) throw new Error("เลือกระบบ 1 หรือ 3 เฟส");
  const current = positive(input.current, "กระแสออกแบบ");
  const temperature = finite(input.temperature, "อุณหภูมิ");
  const circuits = positive(input.circuits, "จำนวนวงจร");
  if (!Number.isInteger(circuits)) throw new Error("จำนวนวงจรต้องเป็นจำนวนเต็ม");
  const group = data.groups.find(row => row.id === input.group);
  const type = data.cable_types.find(row => row.name === input.type);
  if (!group || !type) throw new Error("เลือกชนิดสายและกลุ่มติดตั้ง");
  const ambientTable = group.medium === "ground" ? data.ca_gnd : data.ca_air;
  const ambient = ambientTable.find(row => temperature >= row.tmin && temperature <= row.tmax);
  const ca = Number(type.insulation === "XLPE" ? ambient?.xlpe90 : ambient?.pvc70);
  if (!ambient || !Number.isFinite(ca) || ca <= 0) throw new Error("อุณหภูมินี้ไม่มีตัวคูณที่รองรับ");
  const isTray = String(input.group).startsWith("G7");
  const trayCount = isTray ? Number(input.trayCount ?? 1) : null;
  if (isTray && ![1,2,3].includes(trayCount)) throw new Error("เลือกจำนวนรางเคเบิล 1–3 ราง");
  const grouping = isTray
    ? data.cg.find(row => row.group === input.group && row.cores === input.cores &&
      Number(row.ncirc) === circuits && Number(row.tray) === trayCount)
    : circuits === 1 ? {cg:1,table:"5-8"} : data.cg.find(row =>
      row.group === input.group && row.cores === input.cores && Number(row.ncirc) === circuits);
  if (!grouping) throw new Error(isTray
    ? "ไม่มีตัวคูณรวมกลุ่มสำหรับจำนวนวงจรและจำนวนรางที่เลือก"
    : "จำนวนวงจรนี้ไม่มีตัวคูณรวมกลุ่มที่รองรับ");
  const cg = Number(grouping.cg);
  const rows = data.ampacity.filter(row =>
    row.spec === type.spec && row.group === input.group &&
    row.cores === input.cores && Number(row.phase) === phase &&
    (pvcTables.has(String(row.table)) ? "PVC" : xlpeTables.has(String(row.table)) ? "XLPE" : row.insulation) === type.insulation &&
    row.approx !== true
  ).sort((a, b) => Number(a.size) - Number(b.size));
  if (!rows.length) throw new Error("ไม่มีตารางพิกัดกระแสสำหรับชุดสายและวิธีติดตั้งนี้");
  let candidate;
  let drop;
  for (const row of rows) {
    const iz = Number(row.iz) * ca * cg;
    if (iz < current) continue;
    if (input.checkDrop) {
      drop = voltageDrop({
        ...input, current, phase, size: row.size, material: type.material,
        temperature: type.insulation === "XLPE" ? 90 : 70,
      }, data);
      if (!drop.pass) continue;
    }
    candidate = {size:Number(row.size), it:Number(row.iz), iz, table:row.table};
    break;
  }
  if (!candidate) throw new Error("ไม่มีขนาดสายในชุดข้อมูลที่ผ่านทุกเงื่อนไข");
  return {
    ...candidate, current, ca, cg, phase, type:type.name, group:group.id,
    cores:input.cores, temperature, circuits, trayCount, drop: input.checkDrop ? drop : null,
    source:`${EDITION} ตาราง ${candidate.table}, ${group.medium === "ground" ? "5-44" : "5-43"}, ${grouping.table || "5-8"}`,
  };
}

export function breakerSizing(input, data) {
  const ib = positive(input.ib, "กระแสออกแบบ");
  const iz = positive(input.iz, "พิกัดกระแสสาย");
  const fault = positive(input.fault, "กระแสลัดวงจร");
  const capacity = positive(input.capacity, "พิกัดตัดกระแส");
  const size = positive(input.size, "หน้าตัดสาย");
  if (capacity < fault) throw new Error("พิกัดตัดกระแสต่ำกว่ากระแสลัดวงจร");
  if (input.circuit === "multioutlet" && ib > 50) throw new Error("วงจรหลายเต้ารับเกิน 50 A");
  if (input.circuit === "service" && capacity < 10) throw new Error("จุดรับไฟต้องมีพิกัดตัดกระแสอย่างน้อย 10 kA");
  const minimumRating = input.circuit === "service" && input.utility === "MEA" ? ib * 1.25 : ib;
  const candidates = data.breakers.map(Number).filter(value => value >= minimumRating && value <= iz).sort((a,b) => a-b);
  const rating = candidates[0];
  if (!rating) throw new Error("ไม่มีพิกัดเบรกเกอร์ที่ผ่านเงื่อนไขโหลด สาย และจุดรับไฟ");
  let service = null;
  if (input.circuit === "service") {
    const rows = SERVICE_LIMITS[input.utility]?.filter(row => row.meter === input.meter) || [];
    if (!rows.length) throw new Error("ไม่มีข้อมูลมิเตอร์ที่เลือกในตาราง 2564");
    if (rows.some(row => row.phase && row.phase !== Number(input.phase))) {
      throw new Error("ขนาดมิเตอร์นี้ใช้กับระบบเฟสที่เลือกไม่ได้");
    }
    service = input.utility === "MEA"
      ? rows.find(row => ib <= row.load && rating <= row.max)
      : rows.filter(row => size >= row.cu).at(-1);
    if (!service) throw new Error(input.utility === "MEA"
      ? "โหลดหรือพิกัดเบรกเกอร์เกินขีดจำกัดมิเตอร์"
      : "สายทองแดงเล็กกว่าเกณฑ์ของมิเตอร์");
    if (rating > service.max) throw new Error("พิกัดเบรกเกอร์เกินขีดจำกัดมิเตอร์");
  }
  return {ib, iz, size, rating, capacity, fault, service, pass:true,
    source:input.circuit === "service"
      ? `เงื่อนไข Ib ≤ In ≤ Iz; ${EDITION} ตาราง 3-4/3-5`
      : "เงื่อนไข Ib ≤ In ≤ Iz; ชุดพิกัดอุปกรณ์ในข้อมูลโครงการ"};
}

export function grounding(input, data) {
  const rating = positive(input.rating, "พิกัดเบรกเกอร์");
  const circuitSize = positive(input.circuitSize, "ขนาดสายวงจร");
  const serviceSize = positive(input.serviceSize, "ขนาดสายประธาน");
  const sets = positive(input.sets, "จำนวนชุดขนาน");
  if (!Number.isInteger(sets)) throw new Error("จำนวนชุดขนานต้องเป็นจำนวนเต็ม");
  const earthRating = input.motorCircuit ? positive(input.overloadRating, "พิกัดโอเวอร์โหลด") : rating;
  const equipment = data.pe_breaker.find(row => earthRating <= Number(row.breakerRating));
  if (!equipment) throw new Error("ไม่มีตารางสายดินของบริภัณฑ์สำหรับพิกัดนี้");
  const equipmentSize = Math.min(Number(equipment.earthingSize), circuitSize);
  const effectiveServiceSize = serviceSize * sets;
  const electrode = data.pe_engine.find(row =>
    effectiveServiceSize >= Number(row.phaseMin || 0) &&
    effectiveServiceSize <= Number(row.phaseMax || Infinity));
  if (!electrode) throw new Error("ไม่มีตารางสายต่อหลักดินสำหรับขนาดสายประธานนี้");
  let thermal = null;
  if (input.checkThermal) {
    const fault = positive(input.fault, "กระแสผิดพร่อง");
    const time = positive(input.time, "เวลาตัด");
    const k = positive(input.k, "ค่า k");
    thermal = {required:fault * Math.sqrt(time) / k, pass:equipmentSize >= fault * Math.sqrt(time) / k};
  }
  let rod = null;
  if (input.checkRod) {
    const resistivity = positive(input.resistivity, "ความต้านทานจำเพาะดิน");
    const rodLength = positive(input.rodLength, "ความยาวหลักดิน");
    const rodDiameter = positive(input.rodDiameter, "เส้นผ่านศูนย์กลางหลักดิน") / 1000;
    if (rodDiameter >= rodLength) throw new Error("เส้นผ่านศูนย์กลางหลักดินต้องเล็กกว่าความยาว");
    const ohms = resistivity / (2 * Math.PI * rodLength) *
      (Math.log(4 * rodLength / rodDiameter) - 1);
    rod = {ohms, pass:ohms <= 5, resistivity, rodLength, rodDiameter};
  }
  return {rating, circuitSize, equipmentSize, serviceSize, sets,
    effectiveServiceSize, electrodeSize:Number(electrode.earthingSize), thermal, rod,
    source:`${EDITION} ตาราง 4-1 และ 4-2; IEC 60364-5-54 สำหรับ S ≥ I√t/k; IEEE 142 สำหรับหลักดินเดี่ยว`};
}

export function motorCircuit(input, data) {
  const motorType = input.motorType || "polyphase";
  if (!MOTOR_DEVICE_FACTORS[motorType]) throw new Error("เลือกชนิดมอเตอร์ตามตาราง 6-3");
  const phase = ["singlePhase","dc"].includes(motorType) ? 1 : 3;
  if (input.start === "star-delta" && phase !== 3) throw new Error("สตาร์–เดลตาใช้ได้กับมอเตอร์ 3 เฟสเท่านั้น");
  const voltage = positive(input.voltage, "แรงดัน");
  const power = positive(input.power, "กำลังมอเตอร์");
  const efficiency = fraction(input.efficiency, "ประสิทธิภาพ");
  const pf = motorType === "dc" ? 1 : fraction(input.pf, "เพาเวอร์แฟกเตอร์");
  const flc = Number(input.flc) > 0 ? positive(input.flc, "FLC") :
    power * 1000 / ((phase === 3 ? Math.sqrt(3) : 1) * voltage * efficiency * pf);
  const otherMotors = String(input.otherMotors || "").trim()
    ? String(input.otherMotors).split(",").map(value => positive(value.trim(), "FLC มอเตอร์อื่น"))
    : [];
  const currents = [flc, ...otherMotors].sort((a,b)=>b-a);
  const conductorCurrent = 1.25 * currents[0] + currents.slice(1).reduce((sum,value)=>sum+value,0);
  const cable = cableSizing({
    phase,current:conductorCurrent,temperature:input.temperature,
    circuits:input.circuits,group:input.group,type:input.type,
    cores:input.cores,checkDrop:false,
  }, data);
  const relay = flc * positive(input.overloadFactor || 1.25, "ตัวคูณโอเวอร์โหลด");
  const deviceType = input.deviceType || "inverseBreaker";
  const protectionFactor = MOTOR_DEVICE_FACTORS[motorType]?.[deviceType];
  if (!protectionFactor) throw new Error("เลือกชนิดมอเตอร์และอุปกรณ์ป้องกันตามตาราง 6-3");
  const maxShortCircuitDevice = flc * protectionFactor;
  const ratings=data.breakers.map(Number).filter(Number.isFinite).sort((a,b)=>a-b);
  const conservativeDevice=ratings.filter(value=>value<=maxShortCircuitDevice).at(-1)||null;
  const nextStandardDevice=ratings.some(value=>Math.abs(value-maxShortCircuitDevice)<1e-9)
    ? null : ratings.find(value=>value>maxShortCircuitDevice)||null;
  const starLeadCurrent = input.start === "star-delta" ? flc / Math.sqrt(3) : null;
  const starLeadCable = starLeadCurrent ? cableSizing({
    phase:3,current:starLeadCurrent,temperature:input.temperature,
    circuits:2,group:input.group,type:input.type,cores:input.cores,checkDrop:false,
  }, data) : null;
  return {flc, otherMotors, conductorCurrent, cable, relay, motorType, deviceType, phase,
    protectionFactor, maxShortCircuitDevice, conservativeDevice, nextStandardDevice,
    starLeadCurrent, starLeadCable,
    source:`${EDITION} ตาราง 6-3 และข้อ 6.3.21; เพดานอุปกรณ์ป้องกัน = FLC × ${protectionFactor}` +
      (motorType === "dc" ? "; สาย DC เทียบพิกัดกระแสกรณีตัวนำรับกระแส 2 เส้น ตรวจพิกัดอุปกรณ์สำหรับ DC ก่อนติดตั้ง" : "")};
}

export function powerFactor(input, data) {
  const power = positive(input.power, "กำลังไฟฟ้า");
  const voltage = positive(input.voltage, "แรงดัน");
  const before = fraction(input.before, "PF เดิม");
  const target = fraction(input.target, "PF เป้าหมาย");
  const step = positive(input.step, "ขนาดสเต็ป");
  if (target < before) throw new Error("PF เป้าหมายต้องไม่น้อยกว่า PF เดิม");
  const required = power * (Math.tan(Math.acos(before)) - Math.tan(Math.acos(target)));
  const steps = required <= 0 ? 0 : Math.ceil(required / step - 1e-12);
  const installed = steps * step;
  const remaining = power * Math.tan(Math.acos(before)) - installed;
  const actual = power / Math.sqrt(power * power + remaining * remaining);
  const current = installed * 1000 / (Math.sqrt(3) * voltage);
  const multiplier = positive(input.multiplier || 1.35, "ตัวคูณสายและสวิตช์");
  if (multiplier < 1.35) throw new Error("ตัวคูณสายและสวิตช์ต้องไม่น้อยกว่า 1.35");
  const designCurrent = current * multiplier;
  const cable = steps ? cableSizing({
    phase:3,current:designCurrent,temperature:input.temperature,
    circuits:1,group:input.group,type:input.type,cores:input.cores,checkDrop:false,
  }, data) : null;
  const switchRating = steps ? data.breakers.map(Number).sort((a,b)=>a-b).find(value=>value>=designCurrent) || null : null;
  const detuning = finite(input.detuning || 0, "เปอร์เซ็นต์รีแอกเตอร์");
  if (![0,7,14].includes(detuning)) throw new Error("เลือกรีแอกเตอร์ 0, 7 หรือ 14%");
  const capacitorVoltage = detuning ? voltage / (1 - detuning / 100) : voltage;
  const ratedVoltage = positive(input.capacitorVoltage || voltage, "พิกัดแรงดันคาปาซิเตอร์");
  const voltagePass = ratedVoltage >= capacitorVoltage;
  const penaltyRate = finite(input.penaltyRate || 0, "อัตราค่า PF");
  if (penaltyRate < 0) throw new Error("อัตราค่า PF ต้องไม่ติดลบ");
  const originalReactive = power * Math.tan(Math.acos(before));
  const allowance = power * 0.6197;
  const chargeBefore = Math.floor(Math.max(0,originalReactive - allowance) + 0.5) * penaltyRate;
  const chargeAfter = Math.floor(Math.max(0,remaining - allowance) + 0.5) * penaltyRate;
  return {required,steps,installed,actual,leading:remaining<0,current,designCurrent,
    cable,switchRating,detuning,capacitorVoltage,ratedVoltage,voltagePass,
    penaltyRate,chargeBefore,chargeAfter,savings:chargeBefore-chargeAfter,
    source:`${EDITION} ข้อ 6.5.4; Qc = P(tanφ1 − tanφ2); ค่า PF ประมาณจากเกณฑ์ 61.97% และอัตราที่ผู้ใช้กรอก`};
}

