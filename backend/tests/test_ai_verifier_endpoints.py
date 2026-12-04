import unittest
import os
import sys

# Add backend directory to path to load app and src
sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.main import get_ai_verifier, set_ai_verifier
from src.localization.cv_engine import cv_engine

class TestAIVerifierEndpoints(unittest.TestCase):

    def setUp(self):
        self.initial_state = cv_engine.ai_verifier_enabled

    def tearDown(self):
        # Restore initial state
        cv_engine.ai_verifier_enabled = self.initial_state

    async def async_test_get_ai_verifier_status(self):
        """Verify that get_ai_verifier returns the current verifier state."""
        cv_engine.ai_verifier_enabled = True
        res = await get_ai_verifier()
        self.assertEqual(res, {"enabled": True})

        cv_engine.ai_verifier_enabled = False
        res = await get_ai_verifier()
        self.assertEqual(res, {"enabled": False})

    async def async_test_set_ai_verifier_status(self):
        """Verify that set_ai_verifier updates the verifier state."""
        # Toggle to True
        res = await set_ai_verifier(True)
        self.assertEqual(res, {"enabled": True})
        self.assertTrue(cv_engine.ai_verifier_enabled)

        # Toggle to False
        res = await set_ai_verifier(False)
        self.assertEqual(res, {"enabled": False})
        self.assertFalse(cv_engine.ai_verifier_enabled)

    def test_get_ai_verifier_status(self):
        import anyio
        anyio.run(self.async_test_get_ai_verifier_status)

    def test_set_ai_verifier_status(self):
        import anyio
        anyio.run(self.async_test_set_ai_verifier_status)

if __name__ == '__main__':
    unittest.main()
