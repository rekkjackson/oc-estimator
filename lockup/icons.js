/* Line icons for asset types. Generic shapes, drawn for this app. stroke = currentColor */
const ICONS = {
  pickup: '<path d="M6 52h6m28 0h26m14 0h10V38l-8-4-10-12H58v16H6v14"/><path d="M58 22v16h28"/><circle cx="26" cy="54" r="7"/><circle cx="80" cy="54" r="7"/><path d="M64 26h10l7 9H64z"/>',
  truck: '<path d="M4 50V22h56v28M60 30h18l10 12v8h-6M60 50h4"/><circle cx="20" cy="54" r="7"/><circle cx="72" cy="54" r="7"/><path d="M27 52h38"/><path d="M66 34h10l6 8H66z"/>',
  trailer: '<path d="M8 26h64v22H8zM72 40h18"/><circle cx="34" cy="54" r="6"/><circle cx="48" cy="54" r="6"/><path d="M8 34h64M90 40v-4"/>',
  dump: '<path d="M14 44 66 18l8 22H14z"/><path d="M14 44h60v4H14zM74 44h16"/><circle cx="34" cy="54" r="6"/><circle cx="48" cy="54" r="6"/><path d="M40 44l12-14"/>',
  mower: '<path d="M18 36h48l6 12H12z"/><circle cx="22" cy="52" r="6"/><circle cx="62" cy="52" r="6"/><path d="M60 36 80 8M76 8h10"/><rect x="28" y="26" width="18" height="10" rx="2"/>',
  rider: '<path d="M14 40h56l6 10H10z"/><circle cx="20" cy="52" r="7"/><circle cx="66" cy="52" r="7"/><path d="M40 40V26h14l4 14M34 26h20M54 20v6"/><path d="M28 30h12"/>',
  trimmer: '<path d="M10 54 74 12"/><circle cx="12" cy="54" r="5"/><rect x="62" y="10" width="20" height="12" rx="3" transform="rotate(-33 72 16)"/><path d="M40 34l8 8M6 58l-2 2M18 58l-6-2"/>',
  blower: '<rect x="44" y="10" width="28" height="30" rx="6"/><path d="M50 40 30 52H8M8 46v12M44 24H30l-6 6"/><circle cx="58" cy="25" r="7"/>',
  hedger: '<path d="M8 30h46v8H8z"/><path d="M12 30v-4M18 30v-4M24 30v-4M30 30v-4M36 30v-4M42 30v-4M48 30v-4M12 38v4M18 38v4M24 38v4M30 38v4M36 38v4M42 38v4M48 38v4"/><rect x="54" y="24" width="22" height="20" rx="4"/><path d="M76 30h10v8h-10"/>',
  saw: '<rect x="44" y="20" width="32" height="24" rx="5"/><path d="M44 28H10a6 6 0 0 0 0 12h34"/><path d="M60 20v-6h12M76 30h8"/>',
  drill: '<path d="M18 18h40v16H18zM58 24h18M30 34l-4 16h16l2-16"/><rect x="22" y="50" width="24" height="8" rx="2"/>',
  grinder: '<rect x="20" y="24" width="44" height="14" rx="6"/><circle cx="72" cy="38" r="12"/><path d="M64 31h-4M28 24v-6h10"/>',
  compactor: '<rect x="20" y="38" width="44" height="12"/><path d="M14 50h56M30 38V24h24v14M54 30 76 8M72 8h10"/><rect x="34" y="16" width="16" height="8"/>',
  barrow: '<path d="M10 22h50l-6 22H22z"/><circle cx="58" cy="52" r="7"/><path d="M54 44l4 8M22 44l-6 12M60 22l20-6"/>',
  shovel: '<path d="M48 6v38"/><path d="M38 44h20l-4 16H42z"/><path d="M42 6h12"/>',
  rake: '<path d="M48 6v40"/><path d="M28 46h40M30 46v10M38 46v10M46 46v10M54 46v10M62 46v10"/>',
  tools: '<rect x="12" y="24" width="72" height="32" rx="4"/><path d="M36 24v-8h24v8M12 38h72M44 34v8h8v-8"/>',
  ladder: '<path d="M30 6l-8 54M66 6l8 54M28 18h40M26 30h44M24 42h48M22 54h52"/>',
  pump: '<rect x="16" y="22" width="40" height="28" rx="4"/><path d="M56 30h14v12H56M70 36h14M24 22v-8h24v8"/><circle cx="36" cy="36" r="6"/>',
  battery: '<rect x="18" y="16" width="56" height="34" rx="4"/><path d="M74 26h6v14h-6M30 33h12M36 27v12M52 33h12"/>',
  block: '<rect x="12" y="38" width="34" height="16" rx="2"/><rect x="50" y="38" width="34" height="16" rx="2"/><rect x="30" y="20" width="34" height="16" rx="2"/><path d="M18 46h22M56 46h22M36 28h22"/>',
  paver: '<path d="M10 44 34 32l26 8-24 14z"/><path d="M36 30 60 18l26 8-24 14z"/><path d="M10 44v6l26 10v-6M60 40v6l26-12v-6"/>',
  edging: '<path d="M8 46c14-14 26-14 40 0s26 14 40 0"/><path d="M8 54c14-14 26-14 40 0s26 14 40 0"/>',
  stake: '<path d="M22 8h10v40l-5 10-5-10zM44 8h10v40l-5 10-5-10zM66 8h10v40l-5 10-5-10z"/>',
  pile: '<path d="M6 56c8-22 22-36 42-36s34 14 42 36z"/><path d="M30 44h6M50 36h6M60 48h6M40 52h4"/>',
  bag: '<path d="M26 16h44l6 42H20z"/><path d="M26 16l6-8h32l6 8M36 32h24M36 42h24"/>',
  roll: '<ellipse cx="22" cy="32" rx="10" ry="20"/><path d="M22 12h52M22 52h52"/><ellipse cx="74" cy="32" rx="10" ry="20"/><circle cx="22" cy="32" r="4"/>',
  pipe: '<path d="M6 26h60a10 10 0 0 1 0 20H6"/><path d="M6 26v20M66 26v20M76 30h14v12H76"/>',
  plant: '<path d="M34 40h28l-4 18H38z"/><path d="M48 40V22M48 26c-10 0-16-6-18-14 10 0 16 4 18 14zM48 30c10 0 16-6 18-14-10 0-16 4-18 14z"/>',
  generic: '<rect x="14" y="14" width="64" height="40" rx="8"/><path d="M30 34h32M46 22v24"/>'
};
const ICON_LIST = [['pickup','Pickup'],['truck','Truck'],['trailer','Trailer'],['dump','Dump trailer'],['mower','Push mower'],['rider','Ride-on'],['trimmer','Trimmer'],['blower','Blower'],['hedger','Hedge trimmer'],['saw','Chainsaw'],['drill','Drill / driver'],['grinder','Grinder'],['compactor','Compactor'],['pump','Pump / pressure washer'],['battery','Batteries / chargers'],['barrow','Wheelbarrow'],['shovel','Shovels'],['rake','Rakes'],['ladder','Ladder'],['tools','Tool kit'],['generic','Other']];
function icon(name, cls) { return '<svg class="' + (cls || '') + '" viewBox="0 0 96 64" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || ICONS.generic) + '</svg>'; }
const UI = {
  alert: '<path d="M48 8 88 58H8z"/><path d="M48 26v14M48 48v2"/>',
  check: '<rect x="18" y="8" width="60" height="50" rx="6"/><path d="M30 24l6 6 10-10M30 42l6 6 10-10M54 26h14M54 44h14"/>',
  gauge: '<path d="M14 50a34 34 0 1 1 68 0"/><path d="M48 50l16-18"/><circle cx="48" cy="50" r="4"/>',
  box: '<path d="M14 22 48 8l34 14v28L48 64 14 50z"/><path d="M14 22l34 14 34-14M48 36v28"/>'
};
function uicon(name) { return '<svg viewBox="0 0 96 64" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + UI[name] + '</svg>'; }
