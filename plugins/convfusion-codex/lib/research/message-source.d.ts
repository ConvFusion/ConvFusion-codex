export declare const CONVFUSION_PRODUCER = "convfusion";
export declare const CONVFUSION_MESSAGE_SOURCE: {
    readonly kind: "plugin:convfusion";
};
declare module '@deepseek-ai/dsh-llm' {
    interface MessageSourceMap {
        'plugin:convfusion': {
            readonly kind: 'plugin:convfusion';
        };
    }
}
//# sourceMappingURL=message-source.d.ts.map