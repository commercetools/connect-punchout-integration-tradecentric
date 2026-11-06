import { convertTransportError } from '@core/clients/commercetools/errors/transport-error.js';
import { ErrorBadGateway, ErrorGatewayTimeout, ErrorGeneral } from '@core/libs/errors/app.error.js';

const timeoutError = () =>
  Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });

const socketError = (code: string) => Object.assign(new TypeError('fetch failed'), { cause: { code } });

describe('convertTransportError', () => {
  test('it should answer a gateway timeout when the call timed out', () => {
    // Act
    const error = convertTransportError(timeoutError(), 'commercetools API');

    // Assert
    expect(error).toBeInstanceOf(ErrorGatewayTimeout);
    expect(error.message).toBe('The commercetools API timed out');
  });

  test.each(['UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT', 'ETIMEDOUT'])(
    'it should answer a gateway timeout for the socket error %s',
    (code) => {
      // Act
      const error = convertTransportError(socketError(code), 'commercetools API');

      // Assert
      expect(error).toBeInstanceOf(ErrorGatewayTimeout);
    },
  );

  test.each(['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'EAI_AGAIN'])(
    'it should answer a bad gateway for the socket error %s',
    (code) => {
      // Act
      const error = convertTransportError(socketError(code), 'commercetools API');

      // Assert
      expect(error).toBeInstanceOf(ErrorBadGateway);
      expect(error.message).toBe('The commercetools API could not be reached');
    },
  );

  test('it should answer a bad gateway when fetch fails without a reason', () => {
    // Act
    const error = convertTransportError(new TypeError('Failed to fetch'), 'commercetools API');

    // Assert
    expect(error).toBeInstanceOf(ErrorBadGateway);
  });

  test("it should read the error behind the platform SDK's network error", () => {
    // Arrange
    const sdkError = { statusCode: 0, code: 'NetworkError', message: 'fetch failed', error: timeoutError() };

    // Act
    const error = convertTransportError(sdkError, 'commercetools API');

    // Assert
    expect(error).toBeInstanceOf(ErrorGatewayTimeout);
  });

  test('it should answer an unknown error for anything else, keeping the cause', () => {
    // Arrange
    const failure = new Error('boom');

    // Act
    const error = convertTransportError(failure, 'commercetools API');

    // Assert
    expect(error).toBeInstanceOf(ErrorGeneral);
    expect(error.message).toBe('Unknown error calling the commercetools API');
    expect(error.cause).toBe(failure);
  });
});
