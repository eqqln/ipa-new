export interface JyHttpResponse { status: number; headers: Record<string,string>; data: string; url: string; }
export interface JyHttpOptions { method?: string; url: string; headers?: Record<string,string>; data?: string | Record<string,any>; responseType?: string; timeout?: number; }
export declare const JyHttp: { request(options: JyHttpOptions): Promise<JyHttpResponse>; };
