"""Authentication contracts without importing Torch or loading the model."""
import ast
import asyncio
import hmac
import unittest
from contextlib import asynccontextmanager
from pathlib import Path
from unittest.mock import Mock
from fastapi import FastAPI, HTTPException


class AuthenticationTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        source = ast.parse(Path(__file__).with_name('app.py').read_text(encoding='utf8'))
        functions = [item for item in source.body if isinstance(item, (ast.FunctionDef, ast.AsyncFunctionDef))
                     and item.name in ('authorize', 'lifespan')]
        self.namespace = {'SHARED_TOKEN': 'fixture-only-authentication-token-20261008',
                          'hmac': hmac, 'asyncio': asyncio, 'asynccontextmanager': asynccontextmanager,
                          'HTTPException': HTTPException, 'FastAPI': FastAPI, 'load_model': Mock()}
        exec(compile(ast.Module(body=functions, type_ignores=[]), 'auth-contract', 'exec'), self.namespace)

    def test_authorization_requires_configured_secret_and_correct_token(self):
        authorize = self.namespace['authorize']
        authorize(self.namespace['SHARED_TOKEN'])
        for value in (None, '', 'wrong-token'):
            with self.assertRaises(HTTPException) as failure:
                authorize(value)
            self.assertEqual(failure.exception.status_code, 401)
        self.namespace['SHARED_TOKEN'] = ''
        with self.assertRaises(HTTPException) as failure:
            authorize(None)
        self.assertEqual(failure.exception.status_code, 503)

    async def test_missing_secret_stops_before_model_loading(self):
        self.namespace['SHARED_TOKEN'] = ''
        with self.assertRaises(RuntimeError):
            async with self.namespace['lifespan'](None):
                self.fail('Service must not start')
        self.namespace['load_model'].assert_not_called()


if __name__ == '__main__':
    unittest.main()
