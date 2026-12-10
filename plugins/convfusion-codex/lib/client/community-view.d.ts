import type { Translate } from './i18n/index.js';
interface ViewProps {
    t: Translate;
    sessionId?: string | undefined;
    inputActions?: {
        setDraft(text: string): void;
    } | undefined;
    useInput?: ((selector: (state: {
        draft?: string;
    }) => boolean) => boolean) | undefined;
}
export declare function CommunityView({ t, sessionId, inputActions, useInput }: ViewProps): JSX.Element;
export {};
