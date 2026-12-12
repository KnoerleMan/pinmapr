# Import report: sensorboard-old.cp1252.csv

Device STM32H743ZITx (LQFP144). Every row after the header row is listed below.

- imported: 17
- imported with TODO: 2
- skipped (no signal): 0
- filtered by the profile: 1
- empty rows: 1

| Row | Outcome | Signal | Details |
| ---: | --- | --- | --- |
| 5 | imported | debug_uart.tx |  |
| 6 | imported | debug_uart.rx |  |
| 7 | imported | sensor_i2c.scl |  |
| 8 | imported | sensor_i2c.sda |  |
| 9 | imported | imu_spi.sck |  |
| 10 | imported | imu_spi.miso |  |
| 11 | imported | imu_spi.mosi |  |
| 12 | imported | imu_spi.cs |  |
| 13 | imported | can.rx |  |
| 14 | imported | can.tx |  |
| 15 | imported | analog.vbat_sense |  |
| 16 | imported | analog.dac_out |  |
| 17 | imported | ui.led_status |  |
| 18 | imported | ui.led_error |  |
| 19 | imported | ui.button |  |
| 20 | imported | ui.sensor_irq |  |
| 21 | todo | ui.buzzer | function 'PWM?' is not a signal of STM32H743ZITx |
| 22 | todo | ui.old_testpoint | pin 'PQ.1' does not exist on STM32H743ZITx |
| 23 | filtered |  | filtered by pin exclude /^(VDD\|VSS\|VBAT\|VCAP)/: 'VDD' |
| 25 | imported | debug.swdio |  |
