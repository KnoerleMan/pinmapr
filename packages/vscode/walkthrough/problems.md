# Problems while you type

pinmapr checks the board file on every keystroke, in the text editor and in the visual editor:

- two signals on one pin (`pin-conflict`)
- a function the pin does not offer (`signal-unavailable`)
- an output without `init: low` or `init: high`
- a peripheral split across instances, an I2C line that is not open-drain, a 5 V signal on a pin
  that is not 5 V tolerant, …

Press **Ctrl+.** on a problem for a fix: move the signal to a free pin that offers its function,
add `init`, set `output: open-drain`, or ignore the rule for this one signal **with a reason** that
stays in the file for the review.
