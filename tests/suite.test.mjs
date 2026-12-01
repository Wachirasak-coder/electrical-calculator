import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {cableSizing, breakerSizing, voltageDrop, grounding, motorCircuit, powerFactor} from "../suite/core.js";

const data=JSON.parse(readFileSync(new URL("../data/cable_calc_data.json",import.meta.url),"utf8"));

test("100 A three-phase PVC Group 2 transfers to a 100 A breaker",()=>{
  const cable=cableSizing({
    phase:3,current:100,type:"IEC 01 (THW)",group:"G2",cores:"singleCore",
    temperature:40,circuits:1,checkDrop:false,
  },data);
  assert.equal(cable.size,50);
  assert.equal(cable.it,117);
  assert.equal(cable.iz,117);
  const breaker=breakerSizing({
    ib:cable.current,iz:cable.iz,size:cable.size,circuit:"branch",fault:6,capacity:10,
  },data);
  assert.equal(breaker.rating,100);
});

test("cable tray count changes Group 7 grouping factor and cable size",()=>{
  const input={phase:3,current:110,type:"CV/XLPE 0.6/1 kV",
    group:"G7_NOCOVER_VENTILATED_TOUCHING",cores:"singleCore",
    temperature:40,circuits:2,checkDrop:false};
  const one=cableSizing({...input,trayCount:1},data);
  const three=cableSizing({...input,trayCount:3},data);
  assert.equal(one.cg,0.91);
  assert.equal(three.cg,0.85);
  assert.equal(one.size,25);
  assert.equal(three.size,35);
  const oneCircuit=cableSizing({...input,circuits:1,trayCount:3},data);
  assert.equal(oneCircuit.cg,0.95);
});

test("single-phase voltage drop uses kilometres for resistance",()=>{
  const result=voltageDrop({
    phase:1,voltage:230,current:10,pf:1,material:"copper",size:16,
    length:100,temperature:20,reactance:0,limit:5,
  },data);
  assert.ok(Math.abs(result.volts-2.3)<1e-9);
  assert.ok(Math.abs(result.percent-1)<1e-9);
  assert.ok(result.minimumSize <= 16);
});

test("voltage drop recommends the first available passing conductor",()=>{
  const result=voltageDrop({phase:1,voltage:230,current:40,pf:1,
    material:"copper",size:2.5,length:150,temperature:70,reactance:0,limit:3},data);
  assert.equal(result.pass,false);
  assert.ok(result.minimumSize>2.5);
  const chosen=voltageDrop({phase:1,voltage:230,current:40,pf:1,
    material:"copper",size:result.minimumSize,length:150,temperature:70,reactance:0,limit:3},data);
  assert.equal(chosen.pass,true);
});

test("breaker rejects a service device below fault capacity",()=>{
  assert.throws(()=>breakerSizing({
    ib:30,iz:50,size:10,circuit:"service",utility:"MEA",meter:"15(45)",
    fault:12,capacity:10,
  },data),/พิกัดตัดกระแส/);
});

test("MEA service follows 2564 table 3-4 load and breaker limits",()=>{
  const result=breakerSizing({phase:3,ib:30,iz:50,size:10,circuit:"service",
    utility:"MEA",meter:"15(45)",fault:6,capacity:10},data);
  assert.equal(result.rating,40);
  assert.equal(result.service.max,50);
  assert.equal(result.service.load,30);
  const larger=breakerSizing({phase:3,ib:250,iz:400,size:240,circuit:"service",
    utility:"MEA",meter:"400",fault:6,capacity:10},data);
  assert.equal(larger.service.max,400);
  assert.equal(larger.service.load,300);
  assert.throws(()=>breakerSizing({phase:3,ib:31,iz:63,size:16,circuit:"service",
    utility:"MEA",meter:"15(45)",fault:6,capacity:10},data),/เกินขีดจำกัด/);
});

test("PEA service follows 2564 table 3-5 copper size and breaker limits",()=>{
  const result=breakerSizing({phase:3,ib:150,iz:200,size:50,circuit:"service",
    utility:"PEA",meter:"200",fault:6,capacity:10},data);
  assert.equal(result.rating,160);
  assert.equal(result.service.cu,50);
  assert.equal(result.service.max,160);
  assert.throws(()=>breakerSizing({phase:1,ib:10,iz:20,size:4,circuit:"service",
    utility:"PEA",meter:"200",fault:6,capacity:10},data),/เฟส/);
});

test("grounding distinguishes equipment earth and electrode conductor",()=>{
  const result=grounding({
    rating:100,circuitSize:50,serviceSize:240,sets:1,
    checkThermal:true,fault:10000,time:0.2,k:115,
    checkRod:true,resistivity:100,rodLength:2.4,rodDiameter:16,
  },data);
  assert.ok(result.equipmentSize>0);
  assert.ok(result.electrodeSize>0);
  assert.ok(result.thermal.required>0);
  assert.ok(result.rod.ohms>5);
});

test("motor uses 125 percent of full-load current for the supply cable",()=>{
  const result=motorCircuit({
    power:15,voltage:400,flc:30,efficiency:0.9,pf:0.85,
    start:"star-delta",overloadFactor:1.25,motorType:"polyphase",deviceType:"inverseBreaker",
    type:"IEC 01 (THW)",group:"G2",cores:"singleCore",temperature:40,circuits:1,
  },data);
  assert.equal(result.conductorCurrent,37.5);
  assert.ok(Math.abs(result.starLeadCurrent-30/Math.sqrt(3))<1e-9);
  assert.ok(result.starLeadCable.size>0);
  assert.equal(result.protectionFactor,2.5);
  assert.equal(result.maxShortCircuitDevice,75);
  assert.ok(result.conservativeDevice<=75);
  assert.ok(result.nextStandardDevice>75);
});

test("several motors use 125 percent of the largest FLC plus the others",()=>{
  const result=motorCircuit({
    power:15,voltage:400,flc:30,otherMotors:"20, 10",efficiency:0.9,pf:0.85,
    start:"dol",overloadFactor:1.25,motorType:"wound",deviceType:"slowFuse",
    type:"IEC 01 (THW)",group:"G2",cores:"singleCore",temperature:40,circuits:1,
  },data);
  assert.equal(result.conductorCurrent,67.5);
  assert.equal(result.maxShortCircuitDevice,45);
});

test("single-phase AC motor uses single-phase current and table 6-3",()=>{
  const result=motorCircuit({power:2.2,voltage:230,flc:0,efficiency:0.8,pf:0.8,
    motorType:"singlePhase",deviceType:"instantBreaker",start:"dol",overloadFactor:1.25,
    type:"IEC 01 (THW)",group:"G2",cores:"singleCore",temperature:40,circuits:1},data);
  assert.equal(result.phase,1);
  assert.ok(Math.abs(result.flc-2200/(230*0.8*0.8))<1e-9);
  assert.equal(result.protectionFactor,8);
});

test("DC motor ignores AC power factor and rejects star-delta",()=>{
  const input={power:2.2,voltage:220,flc:0,efficiency:0.8,pf:0,
    motorType:"dc",deviceType:"instantBreaker",start:"dol",overloadFactor:1.25,
    type:"IEC 01 (THW)",group:"G2",cores:"singleCore",temperature:40,circuits:1};
  const result=motorCircuit(input,data);
  assert.equal(result.phase,1);
  assert.ok(Math.abs(result.flc-2200/(220*0.8))<1e-9);
  assert.equal(result.protectionFactor,2.5);
  assert.throws(()=>motorCircuit({...input,start:"star-delta"},data),/3 เฟส/);
});

test("power-factor bank rounds up to a whole number of steps",()=>{
  const result=powerFactor({
    power:100,voltage:400,before:0.72,target:0.95,step:10,
    type:"IEC 01 (THW)",group:"G2",cores:"singleCore",temperature:40,
  },data);
  assert.ok(result.steps>0);
  assert.equal(result.installed,result.steps*10);
  assert.ok(result.cable.size>0);
});

test("power factor at target requires no bank cable or switch",()=>{
  const result=powerFactor({
    power:100,voltage:400,before:0.95,target:0.95,step:10,
    type:"IEC 01 (THW)",group:"G2",cores:"singleCore",temperature:40,
  },data);
  assert.equal(result.required,0);
  assert.equal(result.steps,0);
  assert.equal(result.installed,0);
  assert.equal(result.cable,null);
  assert.equal(result.switchRating,null);
});

test("detuning checks capacitor voltage and user-entered PF rate",()=>{
  const result=powerFactor({
    power:100,voltage:400,before:0.72,target:0.95,step:10,
    detuning:7,capacitorVoltage:440,multiplier:1.35,penaltyRate:56.07,
    type:"IEC 01 (THW)",group:"G2",cores:"singleCore",temperature:40,
  },data);
  assert.ok(result.voltagePass);
  assert.ok(result.chargeBefore>result.chargeAfter);
});
