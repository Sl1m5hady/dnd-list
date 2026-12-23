import tempfile
import unittest
from pathlib import Path
from fastapi.testclient import TestClient
from backend.main import create_app, Character

class TestAPI(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db = Path(self.tmp.name) / "test.db"
        self.app = create_app(self.db, "test-pass")
        self.client = TestClient(self.app)
        self.client.__enter__()
        self.auth = ("player", "test-pass")

    def tearDown(self):
        self.client.__exit__(None, None, None)
        self.tmp.cleanup()

    def test_auth_and_static(self):
        self.assertEqual(self.client.get('/').status_code, 401)
        self.assertEqual(self.client.get('/api/characters', auth=("player","wrong")).status_code, 401)
        response = self.client.get('/', auth=self.auth)
        self.assertEqual(response.status_code, 200)
        self.assertIn("Лист персонажа", response.text)
        self.assertEqual(self.client.get('/frontend/app.mjs', auth=self.auth).status_code, 404)
        self.assertEqual(self.client.get('/app.mjs', auth=self.auth).status_code, 200)

    def test_crud_and_persistence(self):
        c = Character(id="test", name="Elf", hpMax=10, hp=10).model_dump()
        r = self.client.post('/api/characters', json=c, auth=self.auth)
        self.assertEqual(r.status_code, 201, r.text)
        self.assertEqual(r.json()['revision'], 1)
        c["hp"] = 4
        r = self.client.put('/api/characters/test', json={"character":c,"revision":1}, auth=self.auth)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()['revision'], 2)
        self.assertEqual(self.client.put('/api/characters/test', json={"character":c,"revision":1}, auth=self.auth).status_code, 409)
        with TestClient(create_app(self.db,"test-pass")) as other:
            data = other.get('/api/characters', auth=self.auth).json()
            self.assertEqual(data[0]['character']['hp'], 4)
            self.assertEqual(data[0]['revision'], 2)
        self.assertEqual(self.client.delete('/api/characters/test?revision=1', auth=self.auth).status_code,409)
        self.assertEqual(self.client.delete('/api/characters/test?revision=2', auth=self.auth).status_code,204)
        self.assertEqual(self.client.get('/api/characters', auth=self.auth).json(),[])

    def test_validation_and_origin(self):
        c = Character(id="test").model_dump()
        self.assertEqual(self.client.post('/api/characters', json=c, headers={"Origin":"https://evil.example"}, auth=self.auth).status_code,403)
        self.assertEqual(self.client.post('/api/characters', data={"id":"test"}, auth=self.auth).status_code,415)
        c["hp"] = 100
        self.assertEqual(self.client.post('/api/characters', json=c, auth=self.auth).status_code,422)
        c["hp"] = 0
        c["skills"] = {}
        self.assertEqual(self.client.post('/api/characters', json=c, auth=self.auth).status_code,422)
        self.assertEqual(self.client.get('/api/characters', auth=self.auth).json(),[])

    def test_no_auth_for_any_character_operation(self):
        c = Character(id="unauth").model_dump()
        for method, path, payload in (
            ("GET", "/api/characters", None), ("GET", "/api/health", None),
            ("GET", "/style.css", None), ("POST", "/api/characters", c),
            ("PUT", "/api/characters/unauth", {"character":c,"revision":1}),
            ("DELETE", "/api/characters/unauth?revision=1", None),
        ):
            with self.subTest(method=method,path=path):
                response=self.client.request(method,path,json=payload)
                self.assertEqual(response.status_code,401)
                self.assertIn("Basic",response.headers["www-authenticate"])
        self.assertEqual(self.client.get("/api/characters",auth=self.auth).json(),[])

    def test_duplicate_id_and_mismatched_id(self):
        c=Character(id="same",name="original").model_dump()
        self.assertEqual(self.client.post("/api/characters",json=c,auth=self.auth).status_code,201)
        c["name"]="replacement"
        self.assertEqual(self.client.post("/api/characters",json=c,auth=self.auth).status_code,409)
        self.assertEqual(self.client.put("/api/characters/wrong",json={"character":c,"revision":1},auth=self.auth).status_code,400)
        self.assertEqual(self.client.get("/api/characters",auth=self.auth).json()[0]["character"]["name"],"original")

    def test_two_characters_and_stale_revision(self):
        for cid, name in (("first","First"),("second","Second")):
            response=self.client.post("/api/characters",json=Character(id=cid,name=name).model_dump(),auth=self.auth)
            self.assertEqual(response.status_code,201)
        records=self.client.get("/api/characters",auth=self.auth).json()
        updated=records[0]["character"].copy();updated["name"]="New"
        self.assertEqual(self.client.put("/api/characters/first",json={"character":updated,"revision":1},auth=self.auth).status_code,200)
        updated["name"]="Stale"
        self.assertEqual(self.client.put("/api/characters/first",json={"character":updated,"revision":1},auth=self.auth).status_code,409)
        self.assertEqual(self.client.get("/api/characters",auth=self.auth).json()[0]["character"]["name"],"New")
        self.assertEqual(self.client.delete("/api/characters/second?revision=1",auth=self.auth).status_code,204)
        self.assertEqual([x["character"]["id"] for x in self.client.get("/api/characters",auth=self.auth).json()],["first"])

    def test_boundaries_and_unexpected_fields(self):
        base=Character(id="test").model_dump()
        for patch in ({"level":0},{"level":21},{"hpMax":-1},{"inspiration":2},{"successes":4},
                      {"abilities":{**base["abilities"],"str":31}},
                      {"saves":{**base["saves"],"str":2}},
                      {"skills":{**base["skills"],"stealth":3}},
                      {"unknown":"field"},{"gp":1000000},{"attacks":[{}]*51}):
            with self.subTest(patch=list(patch)):
                self.assertEqual(self.client.post("/api/characters",json={**base,**patch},auth=self.auth).status_code,422)
        self.assertEqual(self.client.get("/api/characters",auth=self.auth).json(),[])

    def test_protection_headers_and_private_files(self):
        response=self.client.get("/",auth=self.auth)
        self.assertEqual(response.headers["cache-control"],"no-store")
        self.assertEqual(response.headers["x-frame-options"],"DENY")
        self.assertIn("script-src 'self'",response.headers["content-security-policy"])
        for path in ("/.env","/characters.db","/backend/main.py","/data/characters.db"):
            self.assertEqual(self.client.get(path,auth=self.auth).status_code,404)

if __name__ == '__main__':
    unittest.main()
