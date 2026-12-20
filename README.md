# @zanoo/n8n-nodes-zanoo

This is an n8n community node for [Zanoo](https://zanoo.in). It lets you use Zanoo in your n8n workflows.

Zanoo is a business messaging inbox for WhatsApp, Instagram, Web Chat and Telegram, with contacts, templates, flows and leads. With these nodes your workflows can:

- send WhatsApp templates and messages
- start Zanoo flows
- keep contacts and leads up to date
- start when a customer writes, taps a button or becomes a lead

[n8n](https://n8n.io/) is a [fair-code licensed](https://docs.n8n.io/sustainable-use-license/) workflow automation platform.

[Installation](#installation) · [Credentials](#credentials) · [Operations](#operations) · [Trigger](#trigger) · [Examples](#examples) · [Compatibility](#compatibility) · [Resources](#resources)

## Installation

Follow the [installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) in the n8n community nodes documentation.

On a self-hosted n8n:

1. Go to **Settings → Community Nodes**.
2. Select **Install**.
3. Enter `@zanoo/n8n-nodes-zanoo`.

## Credentials

You need a Zanoo workspace with the Developer API turned on.

1. In Zanoo, open **Settings → Developers → API keys**.
2. Create a key.
   - Choose the **Full access** preset, or tick only the scopes the nodes you use need: `messages:send`, `messages:read`, `templates:read`, `contacts:read`, `contacts:write`, `leads:read`, `leads:write`, `flows:run`, `conversations:read`, `webhooks:manage`.
   - The trigger needs `webhooks:manage`.
3. In n8n, create a **Zanoo API** credential.
4. Paste the key. It starts with `zk_live_`.
5. Leave **API Base URL** as `https://api.zanoo.in`.

n8n checks the key when you save the credential.

## Operations

### Zanoo node

You can also use this node as a tool for an n8n AI Agent.

| Resource | Operation | What it does |
|---|---|---|
| Message | Send Template | Sends an approved WhatsApp template. You pick the number, the template and each placeholder's value from lists. It also takes an optional header file. |
| Message | Send | Sends text, text with quick-reply buttons, an image, a video, audio or a document on WhatsApp, Instagram, Web Chat or Telegram. |
| Flow | Start | Starts a published Zanoo flow for a phone number, an Instagram ID or a conversation, with optional flow variables. |
| Contact | Create or Update | Finds a contact by phone number and creates or updates it. You can set the name, email, tags and custom attributes. |
| Contact | Get / Get Many | Gets one contact, or searches by exact phone, by text or by tag. |
| Lead | Create | Adds a lead. If you leave the name out, Zanoo names the lead after the phone or email. |
| Lead | Get / Get Many | Gets one lead, or searches by exact phone, by text, by stage or by tag. |
| Lead | Move Stage | Moves a lead to another stage of your pipeline. |
| Lead | Assign | Assigns a lead to a team member. An empty value unassigns the lead. |

**Unique Key (optional, on sends and flow starts).** Zanoo carries out each key only once. If the workflow runs again for the same item, the customer still gets only one message. Use a value that identifies the item, such as an order number.

## Trigger

The **Zanoo Trigger** node starts a workflow when one of these happens:

- Message Received
- Button Reply
- Message Status Changed
- Message Failed
- Lead Created
- Lead Stage Changed
- Lead Won

Under **Options** you can narrow the trigger by channel, number, button title, message status or lead stage.

**When you activate the workflow:**

- The node registers its webhook in Zanoo by itself.
- Every delivery is checked against Zanoo's signature. A delivery that fails the check is refused and does not run the workflow.

**When you deactivate it:** the webhook is removed. You don't need to set anything up in Zanoo.

**Good to know:**

- Zanoo only sends webhooks to public `https` addresses.
  - On a self-hosted n8n, set n8n's `WEBHOOK_URL` to its public address.
  - While building, use a tunnel.
- Don't use **Roll secret** on an n8n webhook in Zanoo's **Settings → Developers**. To get a new secret, deactivate the workflow and activate it again.

## Examples

**Welcome new leads on WhatsApp**

1. A form trigger (for example Typeform, Google Forms or a website form) receives a sign-up.
2. **Zanoo → Lead → Create** saves the person as a lead.
3. **Zanoo → Message → Send Template** sends your approved welcome template to their number. Map the person's name to `{{1}}`.

**Copy won leads to a sheet**

1. **Zanoo Trigger → Lead Won** fires when a lead is moved to Won.
2. **Google Sheets → Append Row** adds the lead's name and phone.

**Order updates from your shop**

1. Your shop's trigger fires when an order ships.
2. **Zanoo → Message → Send Template** sends your shipping template.
   - Put the order number in **Unique Key**, so the customer never gets the update twice.

**Hand button replies to your team**

1. **Zanoo Trigger → Button Reply**, with **Options → Only This Reply** set to `Talk to us`, fires when a customer taps that button.
2. **Zanoo → Lead → Assign** gives the lead to a team member.

## Compatibility

- n8n 1.x with community nodes turned on.
- Node.js 20.15 or later.
- These nodes have no runtime dependencies.

## Resources

- [n8n community nodes documentation](https://docs.n8n.io/integrations/#community-nodes)
- [Zanoo Developer API reference](https://api.zanoo.in/v1/docs)
- [Zanoo](https://zanoo.in)
- [Report an issue](https://github.com/Codexlab-Enterprise/n8n-nodes-zanoo/issues)

## License

[MIT](LICENSE)
