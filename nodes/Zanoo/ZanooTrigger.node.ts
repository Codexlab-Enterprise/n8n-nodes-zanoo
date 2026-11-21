import type {
	IDataObject,
	IHookFunctions,
	ILoadOptionsFunctions,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes } from 'n8n-workflow';
import { verifySignature, zanooApiRequest } from './GenericFunctions';
import { LEAD_STAGES } from './descriptions';

/**
 * Zanoo Trigger. Activating the workflow creates a webhook endpoint in Zanoo for this node's URL
 * and the one event chosen (`POST /v1/webhook-endpoints`); deactivating deletes it. The endpoint's
 * signing secret (shown once, at creation) is kept in the node's static data, and every delivery's
 * `Zanoo-Signature` is checked against the raw body before the workflow runs.
 */

/** Trigger choice → Zanoo event type. "Button reply" is a received message of type interactive_reply. */
export const EVENTS: Record<string, string> = {
	messageReceived: 'message.received',
	buttonReply: 'message.received',
	messageStatus: 'message.status',
	leadCreated: 'lead.created',
	leadStageChanged: 'lead.stage_changed',
};

/** Whether a delivered event is one this node was set up for. */
export function matches(event: string, filters: IDataObject, envelope: IDataObject): boolean {
	if (envelope.type !== EVENTS[event]) return false;
	const data = (envelope.data ?? {}) as IDataObject;
	const message = (data.message ?? {}) as IDataObject;
	if (event === 'buttonReply') {
		const reply = message.interactive_reply as IDataObject | undefined;
		if (message.type !== 'interactive_reply' || !reply) return false;
		const want = String(filters.reply ?? '')
			.trim()
			.toLowerCase();
		return (
			!want ||
			[reply.id, reply.title].some(
				(v) =>
					String(v ?? '')
						.trim()
						.toLowerCase() === want,
			)
		);
	}
	if (event === 'messageStatus' && filters.status) return message.status === filters.status;
	if (event === 'leadStageChanged' && filters.toStage)
		return String(data.to_stage ?? '').toLowerCase() === filters.toStage;
	return true;
}

interface EndpointState {
	endpointId?: string;
	secret?: string;
}

export class ZanooTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Zanoo Trigger',
		name: 'zanooTrigger',
		icon: { light: 'file:../../icons/zanoo.svg', dark: 'file:../../icons/zanoo.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["event"]}}',
		description:
			'Starts the workflow when a message, button reply, delivery update or lead event happens in Zanoo',
		defaults: { name: 'Zanoo Trigger' },
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'zanooApi', required: true }],
		webhooks: [
			{ name: 'default', httpMethod: 'POST', responseMode: 'onReceived', path: 'webhook' },
		],
		properties: [
			{
				displayName: 'Trigger On',
				name: 'event',
				type: 'options',
				required: true,
				default: 'messageReceived',
				options: [
					{
						name: 'Button Reply',
						value: 'buttonReply',
						description: 'A customer tapped a button or picked a list option in your message',
					},
					{ name: 'Lead Created', value: 'leadCreated', description: 'A new lead was added' },
					{
						name: 'Lead Stage Changed',
						value: 'leadStageChanged',
						description: 'A lead moved to another stage',
					},
					{
						name: 'Message Received',
						value: 'messageReceived',
						description: 'A customer sent a message',
					},
					{
						name: 'Message Status Changed',
						value: 'messageStatus',
						description: 'A message you sent was sent, delivered, read or failed',
					},
				],
			},
			{
				displayName: 'Channel',
				name: 'channel',
				type: 'options',
				default: '',
				description: 'Only for this channel',
				options: [
					{ name: 'Any', value: '' },
					{ name: 'Instagram', value: 'instagram' },
					{ name: 'Telegram', value: 'telegram' },
					{ name: 'Web Chat', value: 'webchat' },
					{ name: 'WhatsApp', value: 'whatsapp' },
				],
				displayOptions: { show: { event: ['messageReceived', 'buttonReply', 'messageStatus'] } },
			},
			{
				displayName: 'Number or Account Name or ID',
				name: 'channelAccount',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getChannelAccounts', loadOptionsDependsOn: ['channel'] },
				default: '',
				description:
					'Only for this number or account. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
				displayOptions: { show: { event: ['messageReceived', 'buttonReply', 'messageStatus'] } },
			},
			{
				displayName: 'Only This Reply',
				name: 'reply',
				type: 'string',
				default: '',
				description:
					'Only when the button title or ID is exactly this (not case-sensitive). Empty = any button.',
				displayOptions: { show: { event: ['buttonReply'] } },
			},
			{
				displayName: 'Only This Status',
				name: 'status',
				type: 'options',
				default: '',
				options: [
					{ name: 'Any', value: '' },
					{ name: 'Delivered', value: 'delivered' },
					{ name: 'Failed', value: 'failed' },
					{ name: 'Read', value: 'read' },
					{ name: 'Sent', value: 'sent' },
				],
				displayOptions: { show: { event: ['messageStatus'] } },
			},
			{
				displayName: 'Only When Moved To',
				name: 'toStage',
				type: 'options',
				default: '',
				options: [{ name: 'Any', value: '' }, ...LEAD_STAGES],
				displayOptions: { show: { event: ['leadStageChanged'] } },
			},
		],
	};

	methods = {
		loadOptions: {
			async getChannelAccounts(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const channel = this.getCurrentNodeParameter('channel') as string | undefined;
				const me = (await zanooApiRequest.call(this, 'GET', '/me')).data as IDataObject;
				const accounts = ((me.channel_accounts as IDataObject[]) ?? []).filter(
					(a) => !channel || a.channel === channel,
				);
				return [
					{ name: 'Any', value: '' },
					...accounts.map((a) => ({ name: `${a.display} (${a.name})`, value: a.id as string })),
				];
			},
		},
	};

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const state = this.getWorkflowStaticData('node') as EndpointState;
				if (!state.endpointId) return false;
				try {
					const endpoint = (
						await zanooApiRequest.call(
							this,
							'GET',
							`/webhook-endpoints/${encodeURIComponent(state.endpointId)}`,
						)
					).data as IDataObject;
					if (endpoint.url === this.getNodeWebhookUrl('default') && endpoint.enabled !== false)
						return true;
				} catch (error) {
					// Deleted in Zanoo's dashboard: forget it and create a new one. Anything else is reported.
					if ((error as NodeApiError).httpCode !== '404')
						throw new NodeApiError(this.getNode(), error as JsonObject);
				}
				delete state.endpointId;
				delete state.secret;
				return false;
			},

			async create(this: IHookFunctions): Promise<boolean> {
				const event = this.getNodeParameter('event') as string;
				const channel = this.getNodeParameter('channel', '') as string;
				const account = this.getNodeParameter('channelAccount', '') as string;
				const body: IDataObject = {
					url: this.getNodeWebhookUrl('default'),
					events: [EVENTS[event]],
					description: `n8n: ${event}`,
				};
				if (channel) body.channels = [channel];
				if (account) body.channel_accounts = [account];
				const created = (await zanooApiRequest.call(this, 'POST', '/webhook-endpoints', body)) as {
					data: IDataObject;
					secret: string;
				};
				const state = this.getWorkflowStaticData('node') as EndpointState;
				state.endpointId = created.data.id as string;
				state.secret = created.secret;
				return true;
			},

			async delete(this: IHookFunctions): Promise<boolean> {
				const state = this.getWorkflowStaticData('node') as EndpointState;
				if (state.endpointId) {
					try {
						await zanooApiRequest.call(
							this,
							'DELETE',
							`/webhook-endpoints/${encodeURIComponent(state.endpointId)}`,
						);
					} catch (error) {
						// Already gone is fine; anything else is reported.
						if ((error as { httpCode?: string }).httpCode !== '404') return false;
					}
				}
				delete state.endpointId;
				delete state.secret;
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const req = this.getRequestObject();
		const state = this.getWorkflowStaticData('node') as EndpointState;
		if (state.secret) {
			if (!req.rawBody && typeof req.readRawBody === 'function') await req.readRawBody();
			const raw = req.rawBody ? req.rawBody.toString('utf8') : '';
			const header = this.getHeaderData()['zanoo-signature'] as string | undefined;
			if (!raw || !verifySignature(raw, header, state.secret)) {
				const res = this.getResponseObject();
				res.status(401).json({ error: 'Invalid Zanoo-Signature' });
				return { noWebhookResponse: true };
			}
		}

		const envelope = this.getBodyData();
		const filters: IDataObject = {
			reply: this.getNodeParameter('reply', '') as string,
			status: this.getNodeParameter('status', '') as string,
			toStage: this.getNodeParameter('toStage', '') as string,
		};
		if (!matches(this.getNodeParameter('event') as string, filters, envelope)) return {};
		return { workflowData: [this.helpers.returnJsonArray(envelope)] };
	}
}
