import { EmptyAsArray, MAX_LINES, Nullable, Text, Url } from '@core/dtos/common.dto.js';
import Type, { type Static } from 'typebox';

/**
 * TradeCentric's session request (PunchOut: Standard JSON payload for session request). Only the fields the connector
 * reads are declared; anything else is accepted and kept. TradeCentric sends `null` for fields it leaves empty, `pos`
 * included, so every optional field accepts it.
 */
export const TradeCentricPunchoutSessionDraft = Type.Object({
  pos: Type.Optional(Nullable(Text())),
  return_url: Url(),
  redirect_url: Type.Optional(Nullable(Url())),
  params: Type.Object({
    mode: Type.Optional(Nullable(Text())),
    body: Type.Object({
      operation: Type.Optional(
        Type.Union([Type.Literal('create'), Type.Literal('edit'), Type.Literal('inspect'), Type.Null()], {
          default: 'create',
        }),
      ),
      contact: Type.Optional(
        Nullable(
          Type.Object({
            email: Type.Optional(Nullable(Text())),
            name: Type.Optional(Nullable(Text())),
            unique: Type.Optional(Nullable(Text())),
          }),
        ),
      ),
      buyercookie: Type.Optional(Nullable(Text())),
      shipping: Type.Optional(
        Nullable(
          Type.Object({
            data: Type.Object({
              address_name: Type.Optional(Nullable(Text())),
              shipping_id: Type.Optional(Nullable(Text())),
              shipping_street: Type.Optional(Nullable(Text())),
              shipping_city: Type.Optional(Nullable(Text())),
              shipping_state: Type.Optional(Nullable(Text())),
              shipping_zip: Type.Optional(Nullable(Text())),
              shipping_country: Type.Optional(Nullable(Text())),
              country_id: Type.Optional(Nullable(Text())),
            }),
          }),
        ),
      ),
      items: Type.Optional(Nullable(Type.Array(Type.Unknown(), { maxItems: MAX_LINES }))),
    }),
    custom: Type.Optional(
      Nullable(
        EmptyAsArray(
          Type.Object({
            organisation_name: Type.Optional(Nullable(Text())),
            organisation_id: Type.Optional(Nullable(Text())),
          }),
        ),
      ),
    ),
  }),
});
export type TradeCentricPunchoutSessionDraft = Static<typeof TradeCentricPunchoutSessionDraft>;

/**
 * What TradeCentric expects back when the session was created: the start URL.
 */
export type TradeCentricPunchoutSessionStartDto = {
  start_url: string;
};

/**
 * What TradeCentric expects back when the session could not be created: the error page URL and a message.
 */
export type TradeCentricPunchoutSessionErrorDto = {
  start_url?: string;
  message: string;
};

/**
 * What TradeCentric expects back: the start URL, or an error page URL and a message.
 */
export type TradeCentricPunchoutSessionDto = TradeCentricPunchoutSessionStartDto | TradeCentricPunchoutSessionErrorDto;
