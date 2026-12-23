"""Real Chromium regression tests, isolated temporary SQLite; never use live VDS."""
import json
import os
import socket
import tempfile
import threading
import time
import unittest
from pathlib import Path

import httpx
import uvicorn
from playwright.sync_api import sync_playwright, expect

from backend.main import create_app

class BrowserTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory()
        cls.auth = ("player", "local-browser-test")
        app = create_app(Path(cls.temp.name)/"test.db", cls.auth[1])
        cls.sock = socket.socket()
        cls.sock.bind(("127.0.0.1",0))
        cls.url = f"http://127.0.0.1:{cls.sock.getsockname()[1]}"
        cls.server = uvicorn.Server(uvicorn.Config(app,log_level="error",lifespan="on"))
        cls.thread = threading.Thread(target=cls.server.run,kwargs={"sockets":[cls.sock]},daemon=True)
        cls.thread.start()
        for _ in range(100):
            if cls.server.started: break
            time.sleep(.05)
        if not cls.server.started:
            cls.server.should_exit=True
            raise RuntimeError("Local test server did not start")
        cls.pw = sync_playwright().start()
        try:
            cls.browser = cls.pw.chromium.launch(
                executable_path=os.environ.get("DND_BROWSER_EXECUTABLE") or None,
                headless=True, args=["--disable-dev-shm-usage"])
        except Exception:
            cls.pw.stop()
            cls.server.should_exit=True
            cls.thread.join(5)
            cls.temp.cleanup()
            raise

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.server.should_exit=True
        cls.thread.join(5)
        cls.temp.cleanup()

    def setUp(self):
        with httpx.Client(base_url=self.url,auth=self.auth) as api:
            for record in api.get("/api/characters").json():
                cid=record["character"]["id"]
                assert api.delete(f"/api/characters/{cid}?revision={record['revision']}").status_code==204
        self.ctx=self.browser.new_context(http_credentials={"username":self.auth[0],"password":self.auth[1]},
                                          viewport={"width":1600,"height":1100},accept_downloads=True)
        self.page=self.ctx.new_page()
        self.errors=[]
        self.page.on("pageerror",lambda e:self.errors.append(str(e)))
        self.page.goto(self.url)
        expect(self.page.locator("#status")).to_have_text("Подключено к SQLite")

    def tearDown(self):
        self.ctx.close()
        self.assertEqual(self.errors,[])

    def create(self,name="Проверка"):
        self.page.locator("#new").click()
        expect(self.page.locator('[data-field="name"]')).to_be_visible()
        self.page.locator('[data-field="name"]').fill(name)
        self.save()

    def save(self):
        self.page.locator("#save").click()
        expect(self.page.locator("#status")).to_have_text("Сохранено в SQLite")

    def test_paper_layout_at_five_widths(self):
        self.create("Проверка вёрстки")
        for width in (1600,1024,768,390,320):
            with self.subTest(width=width):
                self.page.set_viewport_size({"width":width,"height":1100})
                result=self.page.evaluate("""() => {
                    const labels=[...document.querySelectorAll('.ability-label, .class-level .field:last-child > span')];
                    const overflow=labels.flatMap(el=>{
                        const range=document.createRange();range.selectNodeContents(el);
                        const rects=[...range.getClientRects()].filter(r=>r.width>0);
                        const box=el.getBoundingClientRect();
                        return rects.length!==1 || rects.some(r=>r.left<box.left-1 || r.right>box.right+1)
                            ? [{label:el.textContent,rects:rects.length,available:box.width,rendered:range.getBoundingClientRect().width}] : [];
                    });
                    return {overflow,document:document.documentElement.scrollWidth,viewport:innerWidth};
                }""")
                self.assertEqual(result["overflow"],[],result)
                self.assertLessEqual(result["document"],result["viewport"]+1,result)
        self.assertEqual(self.page.locator("[data-roll]").count(),0)

    def test_save_reload_and_derived_fields(self):
        self.create("Лира")
        self.page.locator('[data-field="level"]').fill("5")
        self.page.locator('[data-ability="wis"]').fill("16")
        self.page.locator('[data-proficiency="skills:perception"]').select_option("2")
        expect(self.page.locator("#passive")).to_have_text("19")
        self.page.locator('[data-field="hpMax"]').fill("20")
        self.page.locator('[data-field="hp"]').fill("20")
        self.page.locator('[data-field="tempHp"]').fill("5")
        self.page.locator("#hp-amount").fill("8")
        self.page.locator('[data-action="damage"]').click()
        expect(self.page.locator('[data-field="hp"]')).to_have_value("17")
        self.page.locator("#addAttack").click()
        self.page.locator('[data-attack="0:name"]').fill("Длинный меч")
        self.save()
        self.page.reload()
        expect(self.page.locator('[data-field="name"]')).to_have_value("Лира")
        expect(self.page.locator('[data-field="hp"]')).to_have_value("17")
        expect(self.page.locator('[data-attack="0:name"]')).to_have_value("Длинный меч")
        expect(self.page.locator("#passive")).to_have_text("19")

    def test_export_import_and_switch(self):
        self.create("Оригинал")
        self.page.locator('[data-field="notes"]').fill("Проверка экспорта")
        self.save()
        with self.page.expect_download() as downloaded:
            self.page.locator("#export").click()
        file=downloaded.value.path()
        data=json.loads(Path(file).read_text())
        self.assertEqual(data["character"]["name"],"Оригинал")
        old=data["character"]["id"]
        data["character"]["name"]="Копия"
        self.page.locator("#file").set_input_files({"name":"copy.json","mimeType":"application/json","buffer":json.dumps(data).encode()})
        expect(self.page.locator('[data-field="name"]')).to_have_value("Копия")
        expect(self.page.locator('[data-field="notes"]')).to_have_value("Проверка экспорта")
        self.assertNotEqual(self.page.locator("#characters").input_value(),old)
        self.page.locator("#characters").select_option(old)
        expect(self.page.locator('[data-field="name"]')).to_have_value("Оригинал")

    def test_conflict_keeps_unsaved_text_and_does_not_overwrite(self):
        self.create("Общий")
        other=self.ctx.new_page()
        other.goto(self.url)
        expect(other.locator('[data-field="name"]')).to_have_value("Общий")
        self.page.locator('[data-field="name"]').fill("Первое изменение")
        self.save()
        other.locator('[data-field="name"]').fill("Устаревшая версия")
        other.locator("#save").click()
        expect(other.locator("#status")).to_contain_text("Конфликт")
        expect(other.locator('[data-field="name"]')).to_have_value("Устаревшая версия")
        with httpx.Client(base_url=self.url,auth=self.auth) as api:
            self.assertEqual(api.get("/api/characters").json()[0]["character"]["name"],"Первое изменение")
        # Discard the test-only local draft when closing the isolated test page.
        other.on("dialog",lambda dlg:dlg.dismiss())
        other.close(run_before_unload=False)

if __name__ == "__main__":
    unittest.main()
