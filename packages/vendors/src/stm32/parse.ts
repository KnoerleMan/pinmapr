import { XMLParser } from 'fast-xml-parser';
import {
  DEVICE_SCHEMA_ID,
  type Device,
  type DevicePin,
  type DeviceSignal,
  type PinType,
} from '@pinmapr/model';

/** Raw data of an ST `mcu/<device>.xml` file. */
export interface StMcu {
  refName: string;
  family: string;
  line: string;
  package: string;
  gpioVersion: string;
  /** IP instance name → IP name, e.g. `USART1` → `USART`. */
  ips: Map<string, string>;
  pins: { name: string; position: string; type: string; signals: { name: string; ioModes?: string }[] }[];
}

/** AF number per (vendor pin name, signal name) from `mcu/IP/GPIO-*_Modes.xml`. */
export type StAfTable = Map<string, Map<string, number>>;

const ARRAYS = new Set([
  'IP',
  'Pin',
  'Signal',
  'GPIO_Pin',
  'PinSignal',
  'SpecificParameter',
  'PossibleValue',
]);

function xmlParser(): XMLParser {
  return new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '',
    parseAttributeValue: false,
    parseTagValue: false,
    isArray: (name) => ARRAYS.has(name),
  });
}

type XmlNode = Record<string, unknown>;
const arr = (v: unknown): XmlNode[] => (Array.isArray(v) ? (v as XmlNode[]) : []);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export function parseMcuXml(xml: string): StMcu {
  const root = xmlParser().parse(xml) as XmlNode;
  const mcu = root['Mcu'] as XmlNode | undefined;
  if (!mcu) throw new Error('not an ST MCU file: missing <Mcu>');
  const ips = new Map<string, string>();
  let gpioVersion = '';
  for (const ip of arr(mcu['IP'])) {
    const name = str(ip['Name']);
    if (name === 'GPIO') gpioVersion = str(ip['Version']);
    ips.set(str(ip['InstanceName']), name);
  }
  return {
    refName: str(mcu['RefName']),
    family: str(mcu['Family']),
    line: str(mcu['Line']),
    package: str(mcu['Package']),
    gpioVersion,
    ips,
    pins: arr(mcu['Pin']).map((pin) => ({
      name: str(pin['Name']),
      position: str(pin['Position']),
      type: str(pin['Type']),
      signals: arr(pin['Signal']).map((s) => {
        const ioModes = str(s['IOModes']);
        return ioModes ? { name: str(s['Name']), ioModes } : { name: str(s['Name']) };
      }),
    })),
  };
}

export function parseGpioModesXml(xml: string): StAfTable {
  const root = xmlParser().parse(xml) as XmlNode;
  const ip = root['IP'] as XmlNode[] | undefined;
  if (!ip?.[0]) throw new Error('not an ST IP modes file: missing <IP>');
  const table: StAfTable = new Map();
  for (const gp of arr(ip[0]['GPIO_Pin'])) {
    const signals = new Map<string, number>();
    for (const ps of arr(gp['PinSignal'])) {
      for (const sp of arr(ps['SpecificParameter'])) {
        if (str(sp['Name']) !== 'GPIO_AF') continue;
        const values = arr(sp['PossibleValue']).map((v) => (typeof v === 'string' ? v : str(v['#text'])));
        if (values.length !== 1) {
          throw new Error(
            `${str(gp['Name'])}/${str(ps['Name'])}: expected one GPIO_AF value, got ${values.length}`,
          );
        }
        const m = /^GPIO_AF(\d+)_/.exec(values[0]!);
        if (!m) throw new Error(`${str(gp['Name'])}/${str(ps['Name'])}: unexpected AF macro ${values[0]}`);
        signals.set(str(ps['Name']), Number(m[1]));
      }
    }
    table.set(str(gp['Name']), signals);
  }
  return table;
}

/** `PC14-OSC32_IN (OSC32_IN)` → `PC14`, `PA13 (JTMS/SWDIO)` → `PA13`; `PC2_C` stays `PC2_C`. */
export function normalizePinName(vendorName: string): string {
  const gpio = /^(P[A-Z]\d+(?:_C)?)(?=$|[-\s(])/.exec(vendorName);
  if (gpio) return gpio[1]!;
  return vendorName.trim();
}

/** `STM32H743A(G-I)Ix` → [`STM32H743AGIx`, `STM32H743AIIx`]. */
export function expandRefName(refName: string): string[] {
  const m = /^(.*?)\(([^)]+)\)(.*)$/.exec(refName);
  if (!m) return [refName];
  return m[2]!.split('-').flatMap((alt) => expandRefName(`${m[1]}${alt}${m[3]}`));
}

const PIN_TYPES: Record<string, PinType> = {
  'I/O': 'io',
  Power: 'power',
  Reset: 'reset',
  Boot: 'boot',
  MonoIO: 'analog',
  NC: 'nc',
};

const ANALOG_SIGNAL =
  /^(ADC\d*_IN[PN]?\d+|DAC\d*_OUT\d+|COMP\d*_IN[PM]\d*|OPAMP\d*_V(INM\d*|INP\d*|OUT)|VREFBUF_OUT)$/;

/** Instance a signal belongs to: the longest known IP instance that prefixes the signal name. */
export function signalPeripheral(signal: string, instances: Iterable<string>): string {
  let best = '';
  for (const inst of instances) {
    if (inst.length > best.length && signal.startsWith(`${inst}_`)) best = inst;
  }
  if (best) return best;
  // Signals named after a bus without a matching IP instance, e.g. `USB_OTG_FS_VBUS`, `DEBUG_JTMS-SWDIO`.
  const otg = /^(USB_OTG_(?:FS|HS))_/.exec(signal);
  if (otg) return otg[1]!;
  return signal.split('_')[0]!;
}

export interface BuildOptions {
  part: string;
  commit: string;
  files: string[];
}

/** Build the normalized device (without patches) from parsed ST data. */
export function buildDevice(mcu: StMcu, afTable: StAfTable, options: BuildOptions): Device {
  const instances = [...mcu.ips.keys()];
  const peripherals: Device['peripherals'] = {};
  const pins: DevicePin[] = mcu.pins.map((raw) => {
    const name = normalizePinName(raw.name);
    const pin: DevicePin = {
      name,
      position: raw.position,
      type: PIN_TYPES[raw.type] ?? 'other',
      signals: [],
    };
    if (raw.name !== name) pin.label = raw.name;
    const gpio = /^P([A-Z])(\d+)(_C)?$/.exec(name);
    if (gpio && pin.type === 'io') {
      pin.port = gpio[1]!;
      pin.index = Number(gpio[2]);
    }
    const afs = afTable.get(raw.name) ?? new Map<string, number>();
    for (const s of raw.signals) {
      let signal: DeviceSignal;
      if (s.name === 'GPIO') {
        const modes = (s.ioModes ?? '')
          .split(',')
          .map((m) => m.trim().toLowerCase())
          .filter((m): m is 'input' | 'output' | 'analog' | 'exti' | 'eventout' =>
            ['input', 'output', 'analog', 'exti', 'eventout'].includes(m),
          );
        signal = { name: 'GPIO', kind: 'gpio', modes };
      } else {
        const peripheral = signalPeripheral(s.name, instances);
        const af = afs.get(s.name);
        if (af !== undefined) signal = { name: s.name, kind: 'af', af, peripheral };
        else if (ANALOG_SIGNAL.test(s.name)) signal = { name: s.name, kind: 'analog', peripheral };
        else signal = { name: s.name, kind: 'system', peripheral };
        if (!peripherals[peripheral]) {
          peripherals[peripheral] = { type: mcu.ips.get(peripheral) ?? peripheral.replace(/\d+$/, '') };
        }
      }
      pin.signals.push(signal);
    }
    pin.signals.sort(compareSignals);
    return pin;
  });

  return {
    schema: DEVICE_SCHEMA_ID,
    part: options.part,
    vendor: 'st',
    family: mcu.family,
    line: mcu.line,
    package: mcu.package,
    mux: { model: 'stm32-af', version: mcu.gpioVersion },
    source: {
      dataset: 'STMicroelectronics/STM32_open_pin_data',
      commit: options.commit,
      files: options.files,
      license: 'BSD-3-Clause',
      patches: [],
    },
    pins,
    peripherals,
  };
}

/** GPIO last, everything else by name. */
export function compareSignals(a: DeviceSignal, b: DeviceSignal): number {
  if ((a.kind === 'gpio') !== (b.kind === 'gpio')) return a.kind === 'gpio' ? 1 : -1;
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
}
