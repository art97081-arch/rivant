# UI Principles

## Client Clarity

Within five seconds, a client must understand:

- how much USDT they give;
- how much RUB they receive;
- that Rivant controls the deal and assigns an anonymized executor automatically;
- what to press next.

## Client Exchange

The client exchange flow must not behave like a public P2P order book. The client should see:

- the fixed Rivant rate;
- the amount they give and receive;
- payment methods;
- expected payout time;
- protected route: USDT in Rivant -> executor -> RUB to client;
- clear next action.

Do not expose public trader rates, names, avatars, or manual trader selection in the client product.

## Deal Room

The Deal Room must answer: "What should I do now?"

It should show:

- current deal status;
- next required action;
- fixed amount and rate;
- anonymized assigned executor;
- payment method;
- chat;
- event/system messages;
- dispute path.

## My Deals

`My Deals` must not duplicate the entire Deal Room. It should summarize deals, show status and next step, and provide entry into the Deal Room.

## Chat

Deal chat is required. It must include system messages for important state changes and should be designed for dispute traceability.
