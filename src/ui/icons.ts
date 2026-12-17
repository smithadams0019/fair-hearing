// Atlassian core icons. Their entry points are CommonJS, so the default export can arrive wrapped.
import EyeOpen from '@atlaskit/icon/core/eye-open';
import Settings from '@atlaskit/icon/core/settings';
import Download from '@atlaskit/icon/core/download';
import Clock from '@atlaskit/icon/core/clock';
import StatusSuccess from '@atlaskit/icon/core/status-success';
import StatusError from '@atlaskit/icon/core/status-error';
import StatusWarning from '@atlaskit/icon/core/status-warning';

type IconComponent = typeof EyeOpen;
const unwrap = (m: unknown): IconComponent => ((m as { default?: IconComponent }).default ?? m) as IconComponent;

export const EyeOpenIcon = unwrap(EyeOpen);
export const SettingsIcon = unwrap(Settings);
export const DownloadIcon = unwrap(Download);
export const ClockIcon = unwrap(Clock);
export const StatusSuccessIcon = unwrap(StatusSuccess);
export const StatusErrorIcon = unwrap(StatusError);
export const StatusWarningIcon = unwrap(StatusWarning);
