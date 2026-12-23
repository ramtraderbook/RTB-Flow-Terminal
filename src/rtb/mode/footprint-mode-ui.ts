// RTB: the UI entry of Footprint mode: imports our own stylesheet and exports the runtime attach hook.
import './footprint-mode.css';
export { attachFootprintMode, getFootprintModeState, isFootprintModeActive, leaveFootprintMode, setFootprintModeSettings, toggleFootprintMode, type FootprintModeDeps } from './footprint-mode-runtime.ts';
