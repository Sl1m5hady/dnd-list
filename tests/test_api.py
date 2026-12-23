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

if __name__ == '__main__':
    unittest.main()
