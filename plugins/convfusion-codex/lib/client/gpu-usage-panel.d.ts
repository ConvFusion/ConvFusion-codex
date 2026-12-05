import type { TimedGpuActivity } from './gpu-host-types.js';
import type { Translate } from './i18n/index.js';
export type GpuProbe = {
    status: 'checking';
} | {
    status: 'error';
    checkedAt: number;
} | ({
    status: 'complete';
} & TimedGpuActivity);
export declare function GpuUsagePanel({ probe, t }: {
    probe: GpuProbe;
    t: Translate;
}): JSX.Element;
