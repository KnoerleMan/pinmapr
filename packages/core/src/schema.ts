import { Board, TODO, toJsonSchema, type Device } from '@pinmapr/model';
import { DeviceIndex } from './device';

type Json = Record<string, unknown>;

const firstPattern = (obj: Json): Json => {
  const pp = obj['patternProperties'] as Record<string, Json>;
  return pp[Object.keys(pp)[0]!]!;
};

/**
 * Board schema specialized for one device: pin and function enums, the functions valid on each pin and
 * the pins valid for each function. Used by the Red Hat YAML extension for completion and validation.
 */
export function deviceBoardSchema(device: Device): Json {
  const index = new DeviceIndex(device);
  const schema = toJsonSchema('board-1', Board) as Json;
  schema['$id'] = `urn:pinmapr:schema:board-1:${device.part}`;
  schema['title'] = `pinmapr board for ${device.part} (${device.package})`;

  const props = schema['properties'] as Record<string, Json>;
  const deviceProps = props['device']!['properties'] as Record<string, Json>;
  deviceProps['part'] = { ...deviceProps['part'], const: device.part };

  const pins = index.gpioPins();
  props['reserved'] = { ...props['reserved'], propertyNames: { enum: pins } };

  const group = firstPattern(props['groups']!);
  const signal = firstPattern((group['properties'] as Record<string, Json>)['signals']!);
  const sp = signal['properties'] as Record<string, Json>;
  sp['pin'] = { ...sp['pin'], enum: [...pins, TODO] };
  sp['function'] = { ...sp['function'], enum: [...index.allFunctions(), TODO] };

  const rules: Json[] = [];
  for (const name of pins) {
    const pin = index.pin(name)!;
    rules.push({
      if: { properties: { pin: { const: name } }, required: ['pin'] },
      then: { properties: { function: { enum: [...index.functionsOf(pin), TODO] } } },
    });
  }
  for (const [fn, offering] of [...index.signalPins].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    rules.push({
      if: { properties: { function: { const: fn } }, required: ['function'] },
      then: { properties: { pin: { enum: [...offering.map((p) => p.name), TODO] } } },
    });
  }
  signal['allOf'] = rules;
  return schema;
}
