import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { test, expect, type Page } from "./fixtures";
import { SqliteStore } from "../server/sqlite-store";
import { storeService } from "../server/store-service";
import { CAMPAIGN } from "../src/activate/types";

test("Nền chung chặn bản sửa dùng cấu hình cũ và xóa được nền concept cũ", () => {
  const db = new SqliteStore(":memory:");
  try {
    const old = db.asset(new Uint8Array([1]), "image/png"), next = db.asset(new Uint8Array([2]), "image/png");
    storeService(db,"configuration/save",{settings:{concept:"superhero",conceptBackgrounds:{superhero:old}}});
    const first=storeService(db,"configuration/get").settings;
    expect(first.invitationBackground.$asset).toBe(old.$asset);
    db.put("invitations",{id:"stale-card",code:"stale-code",eventId:CAMPAIGN.id,background:old,backgroundRevision:first.backgroundRevision});
    const record=db.get("invitations","stale-card");
    storeService(db,"configuration/background/save",{background:next});
    expect(storeService(db,"invitations/repair",{id:record.id,version:record._version,record}).saved).toBe(false);
    const revision=storeService(db,"configuration/get").settings.backgroundRevision;
    storeService(db,"configuration/background/save",{background:next});
    expect(storeService(db,"configuration/get").settings.backgroundRevision).toBe(revision);
    storeService(db,"configuration/background/save",{});
    const cleared=storeService(db,"configuration/get").settings;
    expect(cleared.invitationBackground).toBeUndefined(); expect(cleared.conceptBackgrounds).toBeUndefined();
    expect(cleared.backgroundRevision).not.toBe(revision);
  } finally { db.close(); }
});

async function snapshot(page: Page, code: string) {
  return page.evaluate(async code => {
    const store=await import("/src/activate/employees/storage.ts"), person=(await store.findEmployee(code))!;
    const images=await store.getEmployeeInvitations(person.id);
    const hash=async(blob?:Blob)=>blob?Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",await blob.arrayBuffer()))).map(v=>v.toString(16).padStart(2,"0")).join(""):"";
    return { person:{generated:person.generated,pending:person.pending,selectedId:person.selectedId,rsvp:person.rsvp,respondedAt:person.respondedAt,preferences:person.preferences},
      images:await Promise.all(images.map(async image=>({id:image.id,background:await hash(image.background),portrait:await hash(image.portrait),source:await hash(image.portraitSource),selection:image.selection,revision:image.revision,preview:await hash(image.preview),issuedAt:image.issued?.issuedAt,issuedPortrait:await hash(image.issued?.portrait),issuedBackground:await hash(image.issued?.background),card:await hash(image.issued?.card)}))) };
  },code);
}

test("Quản trị chỉ chỉnh nền; nền áp dụng cho mọi concept, thiệp cũ/mới và bản đã chọn giữa các trình duyệt", async ({ page,browser }) => {
  await page.goto("/admin"); await page.getByLabel("Mã quản trị",{exact:true}).fill("123456");
  await page.getByRole("button",{name:"Đăng nhập",exact:true}).click();
  await page.evaluate(async()=>{
    const store=await import("/src/activate/employees/storage.ts"), {withPortrait}=await import("/src/activate/render.ts");
    const {campaignBackground}=await import("/src/activate/images.ts"),{CAMPAIGN,MODELS}=await import("/src/activate/types.ts");
    await store.importEmployees([{row:2,code:"BG001",name:"Nhân viên nền chung A"},{row:3,code:"BG002",name:"Nhân viên nền chung B"}],"background.xlsx");
    const original=await(await fetch("/studio/sample-portrait.png")).blob();
    for(const [index,code] of ["BG001","BG002"].entries()) {
      const person=(await store.findEmployee(code))!,{attempt}=await store.reserveGeneration(person.id,`bg-seed-${index}`),now=Date.now();
      const image=await withPortrait({id:attempt.invitationId,employeeId:person.id,eventId:CAMPAIGN.id,code:`bg-card-${index}`,name:person.name,agency:"",original,background:await campaignBackground(),sourceVersion:1,revision:0,rsvp:"pending",createdAt:now,updatedAt:now},
        {blob:original,demo:false,selection:{concept:index?"superhero":"business",style:"photo",pose:index?"better":"faster",outfit:index?"superhero":"suit",model:MODELS.klein4b,seed:index,palette:["#123456"]}});
      await store.completeGeneration(attempt.id,image);
      if(!index){await store.selectEmployeeInvitation(person.id,image.id);await store.respondEmployee(person.id,"yes");}
    }
  });
  const a=await browser.newContext(),b=await browser.newContext();
  let aiCalls=0,cutoutCalls=0;
  try {
    for(const context of [a,b]){
      context.on("request",request=>{if(new URL(request.url()).pathname==="/api/portrait/cutout")cutoutCalls++;});
      await context.route("**/api/portrait/generate",async route=>{aiCalls++;await route.fulfill({contentType:"image/png",body:await readFile("public/studio/sample-portrait.png")});});
    }
    const first=await a.newPage(),second=await b.newPage();
    for(const [tab,code] of [[first,"BG001"],[second,"BG002"]] as const){
      await tab.goto("/join");await tab.getByLabel("Mã nhân viên",{exact:true}).fill(code);await tab.getByRole("button",{name:"Tiếp tục",exact:true}).click();
      await expect(tab.locator(".employee-result-card")).toHaveCount(1);
    }
    const beforeA=await snapshot(first,"BG001"),beforeB=await snapshot(second,"BG002");
    const oldSrc=await first.locator(".employee-result-card img").getAttribute("src");
    const image=await page.evaluate(async()=>{
      const {canvasBlob}=await import("/src/activate/images.ts");const c=document.createElement("canvas");c.width=360;c.height=480;
      const g=c.getContext("2d")!;g.fillStyle="#e8f8ed";g.fillRect(0,0,360,480);g.fillStyle="#007a43";g.fillRect(0,0,360,85);
      const blob=await canvasBlob(c),bytes=Array.from(new Uint8Array(await blob.arrayBuffer()));
      const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",await blob.arrayBuffer()))).map(v=>v.toString(16).padStart(2,"0")).join("");return{bytes,hash};
    });
    await page.getByRole("button",{name:"Cấu hình",exact:true}).click();const dialog=page.getByRole("dialog");
    await expect(dialog.getByRole("combobox")).toHaveCount(0);await expect(dialog.getByRole("textbox",{name:/Mô tả bổ sung/})).toHaveCount(0);
    await dialog.getByLabel("Nền thiệp chung",{exact:true}).setInputFiles({name:"nen-su-kien.png",mimeType:"image/png",buffer:Buffer.from(image.bytes)});
    await expect(dialog.getByAltText("Nền thiệp chung",{exact:true})).toBeVisible();
    await dialog.getByRole("button",{name:"Áp dụng cấu hình",exact:true}).click();
    await expect(dialog).not.toBeVisible();
    await expect.poll(()=>first.locator(".employee-result-card img").getAttribute("src")).not.toBe(oldSrc);
    await expect.poll(async()=>(await snapshot(second,"BG002")).images[0].background).toBe(image.hash);
    const afterA=await snapshot(first,"BG001"),afterB=await snapshot(second,"BG002");
    for(const [before,after] of [[beforeA,afterA],[beforeB,afterB]]){
      expect(after.person).toEqual(before.person);
      for(const field of ["portrait","source","selection","revision","issuedAt","issuedPortrait"] as const)expect(after.images[0][field]).toEqual(before.images[0][field]);
      expect(after.images[0].background).toBe(image.hash);expect(after.images[0].preview).not.toBe(before.images[0].preview);
    }
    expect(afterA.images[0].issuedBackground).toBe(image.hash);expect(afterA.images[0].card).not.toBe(beforeA.images[0].card);
    expect(aiCalls).toBe(0);expect(cutoutCalls).toBe(0);
    const download=first.waitForEvent("download");await first.getByRole("button",{name:"Tải thiệp PNG",exact:true}).click();
    expect(createHash("sha256").update(await readFile((await(await download).path())!)).digest("hex")).toBe(afterA.images[0].card);

    await first.getByRole("link",{name:"Tạo ảnh",exact:true}).click();
    await first.getByRole("combobox",{name:"Concept sự kiện",exact:true}).selectOption("astronaut");
    await first.getByRole("button",{name:"Tạo ảnh · Còn 4 lượt",exact:true}).click();
    await expect(first.locator(".employee-result-card")).toHaveCount(2);
    const added=await snapshot(first,"BG001");expect(added.images[1].background).toBe(image.hash);expect(added.images[1].selection?.concept).toBe("astronaut");
    expect(aiCalls).toBe(1);
    const savedCounts=cutoutCalls;
    await page.getByRole("button",{name:"Cấu hình",exact:true}).click();
    await expect(dialog.getByAltText("Nền thiệp chung",{exact:true})).toBeVisible();
    await dialog.getByRole("button",{name:"Xóa ảnh",exact:true}).click();
    await dialog.getByRole("button",{name:"Áp dụng cấu hình",exact:true}).click();
    await expect.poll(async()=>(await snapshot(first,"BG001")).images[0].background).toBe(beforeA.images[0].background);
    const reset=await snapshot(first,"BG001");expect(reset.images[1].background).toBe(beforeA.images[0].background);expect(reset.person).toEqual(added.person);
    expect(aiCalls).toBe(1);expect(cutoutCalls).toBe(savedCounts);
  } finally { await a.close();await b.close(); }
});
