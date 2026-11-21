'use strict';

/**
 * Runs the built nodes (dist/) with small fakes of n8n's execution contexts, so the requests sent to
 * Zanoo and the trigger's subscribe / verify / filter steps are checked without an n8n instance.
 */
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const { Zanoo, templatePayload } = require('../dist/nodes/Zanoo/Zanoo.node.js');
const { ZanooTrigger, matches } = require('../dist/nodes/Zanoo/ZanooTrigger.node.js');
const { verifySignature, e164 } = require('../dist/nodes/Zanoo/GenericFunctions.js');

const sign = (secret, raw, t = Math.floor(Date.now() / 1000)) =>
	`t=${t},v1=${crypto.createHmac('sha256', secret).update(`${t}.${raw}`).digest('hex')}`;

/** A fake context: parameters by name (dotted paths allowed), and a recorder for HTTP calls. */
function context({
	params = {},
	items = 1,
	answers = [],
	staticData = {},
	webhookUrl = 'https://n8n.example.com/webhook/abc/webhook',
}) {
	const calls = [];
	const get = (name, fallback) => {
		const v = name.split('.').reduce((o, k) => (o == null ? undefined : o[k]), params);
		return v === undefined ? fallback : v;
	};
	return {
		calls,
		staticData,
		getInputData: () => Array.from({ length: items }, () => ({ json: {} })),
		getNodeParameter: (name, _i, fallback) => get(name, typeof _i === 'number' ? fallback : _i),
		getCurrentNodeParameter: (name) => get(name),
		getCredentials: async () => ({ apiKey: 'zk_live_x', baseUrl: 'https://api.zanoo.in/' }),
		getNode: () => ({
			name: 'Zanoo',
			type: 'n8n-nodes-zanoo.zanoo',
			typeVersion: 1,
			parameters: {},
		}),
		getWorkflow: () => ({ id: 'wf1' }),
		getWorkflowStaticData: () => staticData,
		getNodeWebhookUrl: () => webhookUrl,
		continueOnFail: () => false,
		helpers: {
			httpRequestWithAuthentication: async (cred, options) => {
				assert.strictEqual(cred, 'zanooApi');
				calls.push(options);
				const next = answers.shift();
				if (next instanceof Error) throw next;
				return next;
			},
			returnJsonArray: (o) => [{ json: o }],
		},
	};
}

const template = {
	id: 'tpl_1',
	name: 'order_shipped',
	language: 'en',
	channel_account: 'wa_1',
	variables: [
		{ key: '1', component: 'body', example: 'Asha' },
		{ key: 'button.0', component: 'button', example: '58213' },
	],
};

test('signature check and phone clean-up match the Developer API rules', () => {
	const raw = '{"id":"evt_1"}';
	assert.ok(verifySignature(raw, sign('whsec_a', raw), 'whsec_a'));
	assert.ok(!verifySignature(raw, sign('whsec_b', raw), 'whsec_a'));
	assert.ok(
		!verifySignature(raw, sign('whsec_a', raw, Math.floor(Date.now() / 1000) - 600), 'whsec_a'),
	);
	assert.ok(!verifySignature(raw, undefined, 'whsec_a'));
	assert.strictEqual(e164('0091 98765-43210'), '+919876543210');
	assert.strictEqual(e164('9876543210'), '9876543210');
});

test('template variables: body and header go in variables, link-button endings in buttons', () => {
	assert.deepStrictEqual(
		templatePayload(
			{ name: 't', language: 'en' },
			[
				{ key: '1', value: 'Asha' },
				{ key: 'header.1', value: 'Diwali' },
				{ key: 'button.0', value: '58213' },
			],
			{ url: 'https://x.example/a.pdf' },
		),
		{
			name: 't',
			language: 'en',
			variables: { 1: 'Asha', 'header.1': 'Diwali' },
			buttons: [{ index: 0, text: '58213' }],
			header_media: { url: 'https://x.example/a.pdf' },
		},
	);
});

test('Send Template: reads the template once, sends name/language/variables with a scoped Idempotency-Key', async () => {
	const ctx = context({
		items: 2,
		params: {
			resource: 'message',
			operation: 'sendTemplate',
			template: 'tpl_1',
			to: '+91 98765 43210',
			variables: {
				variable: [
					{ key: '1', value: 'Asha' },
					{ key: 'button.0', value: '58213' },
				],
			},
			options: { idempotencyKey: 'order-58213' },
		},
		answers: [
			{ data: template },
			{ data: { id: 'msg_wa_1', status: 'queued' } },
			{ data: { id: 'msg_wa_2', status: 'queued' } },
		],
	});
	const [out] = await new Zanoo().execute.call(ctx);
	assert.deepStrictEqual(
		out.map((o) => [o.json.id, o.pairedItem.item]),
		[
			['msg_wa_1', 0],
			['msg_wa_2', 1],
		],
	);
	assert.strictEqual(ctx.calls.length, 3, 'the template is fetched once for both items');
	const send = ctx.calls[1];
	assert.strictEqual(send.url, 'https://api.zanoo.in/v1/messages');
	assert.strictEqual(send.method, 'POST');
	assert.strictEqual(send.headers['Idempotency-Key'], 'n8n:wf1:send_template:order-58213');
	assert.deepStrictEqual(send.body, {
		channel: 'whatsapp',
		channel_account: 'wa_1',
		to: '+919876543210',
		type: 'template',
		template: {
			name: 'order_shipped',
			language: 'en',
			variables: { 1: 'Asha' },
			buttons: [{ index: 0, text: '58213' }],
		},
	});
});

test('Send: quick-reply buttons on Telegram need a conversation and at most 3 buttons', async () => {
	const ctx = context({
		params: {
			resource: 'message',
			operation: 'send',
			channel: 'telegram',
			conversationId: 'conv_tg_1',
			messageType: 'buttons',
			text: 'Confirm?',
			buttons: { button: [{ id: 'yes', title: 'Yes' }, { title: 'No' }] },
		},
		answers: [{ data: { id: 'msg_tg_1' } }],
	});
	await new Zanoo().execute.call(ctx);
	assert.deepStrictEqual(ctx.calls[0].body, {
		channel: 'telegram',
		conversation_id: 'conv_tg_1',
		type: 'buttons',
		text: 'Confirm?',
		buttons: [
			{ id: 'yes', title: 'Yes' },
			{ id: 'btn_2', title: 'No' },
		],
	});
	const tooMany = context({
		params: {
			resource: 'message',
			operation: 'send',
			channel: 'whatsapp',
			to: '+919876543210',
			messageType: 'buttons',
			text: 'x',
			buttons: { button: [1, 2, 3, 4].map((n) => ({ title: `b${n}` })) },
		},
	});
	await assert.rejects(new Zanoo().execute.call(tooMany), /1 to 3 buttons/);
});

test('Lead: create, move stage with expected version, and get many with a limit across pages', async () => {
	const ctx = context({
		params: {
			resource: 'lead',
			operation: 'create',
			name: 'Asha',
			additionalFields: {
				phone: '919876543210',
				stage: 'qualified',
				tags: 'web, ads',
				customFields: { field: [{ key: 'budget', value: '50000' }] },
			},
		},
		answers: [{ data: { id: 'lead_1' } }],
	});
	await new Zanoo().execute.call(ctx);
	assert.deepStrictEqual(ctx.calls[0].body, {
		name: 'Asha',
		phone: '+919876543210',
		stage: 'qualified',
		tags: ['web', 'ads'],
		custom_fields: { budget: '50000' },
	});

	const move = context({
		params: {
			resource: 'lead',
			operation: 'moveStage',
			leadId: 'lead_1',
			stage: 'won',
			expectedVersion: 3,
		},
		answers: [{ data: { id: 'lead_1', stage: 'won' } }],
	});
	await new Zanoo().execute.call(move);
	assert.strictEqual(move.calls[0].url, 'https://api.zanoo.in/v1/leads/lead_1/stage');
	assert.deepStrictEqual(move.calls[0].body, { stage: 'won', expected_version: 3 });

	const many = context({
		params: {
			resource: 'lead',
			operation: 'getAll',
			returnAll: false,
			limit: 3,
			filters: { q: '9876543210' },
		},
		answers: [
			{ data: [{ id: 'a' }, { id: 'b' }], next_cursor: 'C1' },
			{ data: [{ id: 'c' }, { id: 'd' }], next_cursor: 'C2' },
		],
	});
	const [rows] = await new Zanoo().execute.call(many);
	assert.deepStrictEqual(
		rows.map((r) => r.json.id),
		['a', 'b', 'c'],
	);
	assert.strictEqual(many.calls[1].qs.cursor, 'C1');
	assert.strictEqual(many.calls[0].qs.q, '9876543210');
});

test('Zanoo errors carry the hint and the field', async () => {
	const err = Object.assign(new Error('Request failed with status code 422'), {
		response: {
			status: 422,
			data: {
				error: {
					code: 'OUTSIDE_WINDOW',
					message: 'The 24-hour window is closed.',
					param: 'type',
					request_id: 'req_1',
				},
			},
		},
	});
	const ctx = context({
		params: {
			resource: 'message',
			operation: 'send',
			channel: 'whatsapp',
			to: '+919876543210',
			messageType: 'text',
			text: 'Hi',
		},
		answers: [err],
	});
	await assert.rejects(
		new Zanoo().execute.call(ctx),
		(e) =>
			/24-hour window/.test(e.message) &&
			/Send a template instead/.test(e.description) &&
			/Field: type/.test(e.description),
	);
});

test('Trigger: activation creates one endpoint for the event and keeps its secret; deactivation deletes it', async () => {
	const staticData = {};
	const node = new ZanooTrigger();
	const ctx = context({
		params: { event: 'buttonReply', channel: 'whatsapp', channelAccount: 'wa_1' },
		staticData,
		answers: [
			{
				data: { id: 'we_1', url: 'https://n8n.example.com/webhook/abc/webhook' },
				secret: 'whsec_s',
			},
		],
	});
	assert.strictEqual(await node.webhookMethods.default.checkExists.call(ctx), false);
	assert.strictEqual(await node.webhookMethods.default.create.call(ctx), true);
	assert.deepStrictEqual(ctx.calls[0].body, {
		url: 'https://n8n.example.com/webhook/abc/webhook',
		events: ['message.received'],
		description: 'n8n: buttonReply',
		channels: ['whatsapp'],
		channel_accounts: ['wa_1'],
	});
	assert.deepStrictEqual(staticData, { endpointId: 'we_1', secret: 'whsec_s' });

	const check = context({
		staticData,
		answers: [
			{ data: { id: 'we_1', url: 'https://n8n.example.com/webhook/abc/webhook', enabled: true } },
		],
	});
	assert.strictEqual(await node.webhookMethods.default.checkExists.call(check), true);

	const gone = Object.assign(new Error('404'), {
		response: {
			status: 404,
			data: { error: { code: 'NOT_FOUND', message: 'No such webhook endpoint.' } },
		},
		httpCode: '404',
	});
	const del = context({ staticData, answers: [gone] });
	assert.strictEqual(await node.webhookMethods.default.delete.call(del), true);
	assert.strictEqual(del.calls[0].method, 'DELETE');
	assert.deepStrictEqual(staticData, {});
});

test('Trigger: a delivery runs the workflow only with a valid signature and a matching event', async () => {
	const node = new ZanooTrigger();
	const envelope = {
		id: 'evt_1',
		type: 'message.received',
		data: {
			message: {
				type: 'interactive_reply',
				interactive_reply: { id: 'confirm_cod', title: 'Yes, confirm' },
				status: 'received',
			},
		},
	};
	const raw = JSON.stringify(envelope);
	const run = async ({ header, params = { event: 'buttonReply' } }) => {
		let status = 200;
		const ctx = {
			...context({ params, staticData: { endpointId: 'we_1', secret: 'whsec_s' } }),
			getRequestObject: () => ({ rawBody: Buffer.from(raw) }),
			getHeaderData: () => ({ 'zanoo-signature': header }),
			getBodyData: () => envelope,
			getResponseObject: () => ({ status: (s) => ((status = s), { json: () => undefined }) }),
		};
		const result = await node.webhook.call(ctx);
		return { result, status };
	};
	const ok = await run({ header: sign('whsec_s', raw) });
	assert.strictEqual(ok.result.workflowData[0][0].json.id, 'evt_1');
	const bad = await run({ header: sign('whsec_other', raw) });
	assert.deepStrictEqual([bad.status, bad.result], [401, { noWebhookResponse: true }]);
	const filtered = await run({
		header: sign('whsec_s', raw),
		params: { event: 'buttonReply', reply: 'No' },
	});
	assert.deepStrictEqual(filtered.result, {});
});

test('Trigger filters: stage, status and event type', () => {
	const lead = { type: 'lead.stage_changed', data: { to_stage: 'won' } };
	assert.ok(matches('leadStageChanged', { toStage: 'won' }, lead));
	assert.ok(!matches('leadStageChanged', { toStage: 'lost' }, lead));
	assert.ok(matches('leadStageChanged', {}, lead));
	const status = { type: 'message.status', data: { message: { status: 'failed' } } };
	assert.ok(matches('messageStatus', { status: 'failed' }, status));
	assert.ok(!matches('messageStatus', { status: 'read' }, status));
	assert.ok(!matches('messageReceived', {}, status));
});
