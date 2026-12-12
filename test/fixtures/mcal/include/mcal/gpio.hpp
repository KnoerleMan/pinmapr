// Stub of the MCAL GPIO API assumed by the built-in `cpp-header` template.
// The real signature is unknown (see CLAUDE.md, "Open points"); keep this stub and the template in sync.
#pragma once

struct GPIOA {};
struct GPIOB {};
struct GPIOC {};
struct GPIOD {};
struct GPIOE {};
struct GPIOF {};
struct GPIOG {};
struct GPIOH {};
struct GPIOI {};
struct GPIOJ {};
struct GPIOK {};

namespace mcal::gpio {

enum class Speed { Low, Medium, High, VeryHigh };
enum class Type { PushPull, OpenDrain };
enum class Pull { None, Up, Down };
enum class Level { Low, High };

template <typename Port, unsigned Pin, Speed S, Type T, Pull P, unsigned AF>
struct AlternatePin {
  static_assert(Pin < 16, "pin index out of range");
  static_assert(AF < 16, "alternate function out of range");
};

template <typename Port, unsigned Pin, Speed S, Type T, Pull P, Level L>
struct OutputPin {
  static_assert(Pin < 16, "pin index out of range");
};

template <typename Port, unsigned Pin, Pull P>
struct InputPin {
  static_assert(Pin < 16, "pin index out of range");
};

template <typename Port, unsigned Pin>
struct AnalogPin {
  static_assert(Pin < 16, "pin index out of range");
};

}  // namespace mcal::gpio
