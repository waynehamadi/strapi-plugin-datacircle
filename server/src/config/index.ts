export interface DatacircleConfig {
  /** How long an answer of the API is kept, in seconds. 0 keeps none. */
  keepSeconds: number;
  /** The API's address. */
  api: string;
}

export const API = 'https://api.datacircle.dev/v1';

export default {
  default: { keepSeconds: 300, api: API } as DatacircleConfig,
  validator(config: Partial<DatacircleConfig>) {
    if (typeof config.keepSeconds !== 'number' || !(config.keepSeconds >= 0)) {
      throw new Error('datacircle: keepSeconds must be a number of seconds, 0 or more');
    }
    if (typeof config.api !== 'string' || !/^https?:\/\/[^/]/.test(config.api)) {
      throw new Error('datacircle: api must be an address that starts with https://');
    }
  },
};
