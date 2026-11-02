import Type, { type TSchema, type TStringOptions } from 'typebox';

/**
 * The most lines a cart or a purchase order may carry.
 */
export const MAX_LINES = 1000;

/**
 * An identifier, name or short value: at most 255 characters.
 */
export const Text = (options: TStringOptions = {}) => Type.String({ maxLength: 255, ...options });

/**
 * A description or comment: at most 4000 characters.
 */
export const LongText = () => Type.String({ maxLength: 4000 });

/**
 * A URL: at most 2048 characters.
 */
export const Url = () => Type.String({ minLength: 1, maxLength: 2048 });

/**
 * A value that may also come as `null`, as some callers send for fields they leave empty.
 */
export const Nullable = <T extends TSchema>(schema: T) => Type.Union([schema, Type.Null()]);

/**
 * An object that may also come as an empty array, as some callers send for an object with no fields.
 */
export const EmptyAsArray = <T extends TSchema>(schema: T) =>
  Type.Union([schema, Type.Array(Type.Never(), { maxItems: 0 })]);
