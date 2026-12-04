import { ErrorBadGateway } from '@core/libs/errors/app.error.js';
import { readJson } from '@core/libs/http/read-json.js';

describe('readJson', () => {
  test('it should answer the JSON body', async () => {
    // Arrange
    const response = Response.json({ id: 'ses-1' });

    // Act
    const body = await readJson<{ id: string }>(response, 'commercetools Session API');

    // Assert
    expect(body).toEqual({ id: 'ses-1' });
  });

  test('it should fail as a bad gateway that does not quote the body when the body is not JSON', async () => {
    // Arrange
    const response = new Response('<html>jane@acme.test</html>', { status: 200 });

    // Act
    const act = readJson(response, 'commercetools Session API');

    // Assert
    await expect(act).rejects.toMatchObject({
      constructor: ErrorBadGateway,
      message: 'The commercetools Session API answered a body that is not JSON',
      cause: expect.any(SyntaxError),
    });
  });
});
