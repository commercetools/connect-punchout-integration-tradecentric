import { ApiKeyAuthenticationHook } from '@core/libs/security/authentication/api-key.hook.js';
import { createTestServer } from '@tests/helpers/server.helper.js';

const serverWithProtectedRoute = async () => {
  const server = await createTestServer();
  const apiKeyAuthHook = new ApiKeyAuthenticationHook('secret-key');
  server.get(
    '/protected',
    {
      onRequest: [apiKeyAuthHook.authenticate()],
    },
    async () => ({ ok: true }),
  );

  return server;
};

describe('ApiKeyAuthenticationHook', () => {
  test('it should let a request with the right bearer key through', async () => {
    // Arrange
    const server = await serverWithProtectedRoute();

    // Act
    const response = await server.inject({ url: '/protected', headers: { 'x-api-key': 'secret-key' } });

    // Assert
    expect(response.statusCode).toBe(200);
  });

  test.each([
    ['no header', {}],
    ['a wrong key', { 'x-api-key': 'other-key' }],
    ['a key of another length', { 'x-api-key': 's' }],
    ['the key in the authorization header', { authorization: 'Bearer secret-key' }],
  ])('it should refuse a request with %s', async (_case, headers) => {
    // Arrange
    const server = await serverWithProtectedRoute();

    // Act
    const response = await server.inject({ url: '/protected', headers });

    // Assert
    expect(response.statusCode).toBe(401);
    expect(response.json().errors[0]).toMatchObject({ code: 'Unauthorized' });
  });
});
