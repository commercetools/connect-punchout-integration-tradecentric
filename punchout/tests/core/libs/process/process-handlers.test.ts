import { EventEmitter } from 'node:events';
import { registerProcessHandlers } from '@core/libs/process/process-handlers.js';
import { fakeLogger } from '@tests/helpers/server.helper.js';

const setup = (close: () => Promise<unknown> = async () => undefined) => {
  const target = new EventEmitter();
  const logger = fakeLogger();
  const exit = vi.fn();
  registerProcessHandlers({ close: vi.fn(close), logger, exit, target });

  return { target, logger, exit };
};

const settle = () => new Promise((resolve) => setImmediate(resolve));

describe('registerProcessHandlers', () => {
  test('it should close the server and exit with 0 on SIGTERM', async () => {
    // Arrange
    const { target, exit } = setup();

    // Act
    target.emit('SIGTERM');
    await settle();

    // Assert
    expect(exit).toHaveBeenCalledWith(0);
  });

  test.each([
    ['unhandledRejection', 'Unhandled promise rejection'],
    ['uncaughtException', 'Uncaught exception'],
  ])('it should log the error and exit with 1 on %s', async (event, message) => {
    // Arrange
    const { target, logger, exit } = setup();

    // Act
    target.emit(event, new TypeError('boom'));
    await settle();

    // Assert
    expect(logger.error).toHaveBeenCalledWith(
      { error: expect.objectContaining({ name: 'TypeError', message: 'boom' }) },
      message,
    );
    expect(exit).toHaveBeenCalledWith(1);
  });

  test('it should shut down only once', async () => {
    // Arrange
    const { target, exit } = setup();

    // Act
    target.emit('uncaughtException', new Error('first'));
    target.emit('SIGTERM');
    await settle();

    // Assert
    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
  });

  test('it should still exit when the server cannot be closed', async () => {
    // Arrange
    const { target, logger, exit } = setup(async () => {
      throw new Error('close failed');
    });

    // Act
    target.emit('SIGTERM');
    await settle();

    // Assert
    expect(logger.error).toHaveBeenCalledWith(expect.anything(), 'The server could not be closed');
    expect(exit).toHaveBeenCalledWith(0);
  });
});
