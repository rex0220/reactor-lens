import type { HelpTexts } from './help';

// 使い方の案内（英語）。形と、書く決まりは help-ja.ts と同じ。

export const helpEn: HelpTexts = {
  open: 'Help',
  title: 'How to use Reactor Lens',
  close: 'Close',
  tabList: 'Help topics',
  tabs: { start: 'Start here', screen: 'The screen', moving: 'Moving in time', words: 'Reactor terms', about: 'About the calculation' },
  readme: 'More details (README)',
  newTab: '(opens in a new tab)',
  start: {
    intro: 'Reactor Lens lets you step a pressurized water reactor forward and back in time, and see how reactivity, temperature and pressure push on each other to set its power. It is a simple calculation for learning. It cannot be used to judge the safety of a real reactor, or to run one.',
    before: 'You can follow these steps from the first screen. If [Pull the rods a little] is already selected, choose another experiment first.',
    steps: [
      ['Choose [Pull the rods a little] under [Experiment].', 'A reactor running at its rated power appears, at its starting state. [Thermal power] is 3,000 MWt. [What happened] tells you about the operation scheduled at 10 s.'],
      ['Press [Next event].', 'It stops at 10 s, just before the scheduled operation. Nothing changes up to here, because the heat made balances the heat the turbine uses.'],
      ['Choose [1 s] under [Section], and press [Step].', 'It goes on to 11 s. The rods start to come out, reactivity turns positive, and thermal power rises from 100.0% to 102.1%. [What happened] names what changed reactivity the most.'],
      ['Press [Step] 5 more times.', 'It goes on to 16 s. On the way, at 15.7 s, thermal power peaked at 108.6%. The rods reach their target, but the fuel keeps warming, and that lowers reactivity.'],
      ['Press [Step Back].', 'It goes back to 15 s. Every value is the same as it was at 15 s. Press [Step] to see the peak again.'],
      ['Choose [Reactivity] above the figure and [10] under [Speed], press [Run], and press [Pause] after 1 minute on the reactor clock.', '[Rods] points right, while [Doppler] and [Moderator] point left. As the fuel and the water warm up, these two hold the power down. [Total] has come down close to 0.'],
      ['Choose [10 min] under [Section], and press [Step].', 'It goes on to exactly 10 minutes. Thermal power is back at 100.0%. The rods are farther out, but the power is the same as before. What changed is the temperature. To see the whole rise and return, choose [Waveform] above the figure, then [Power, reactivity] and a time span of [10 min].'],
      ['Under [Rebuild], set [Doppler coefficient] and [Moderator coefficient] to 0, and press [Restart with these values].', 'Now warming up does not change reactivity. The two coefficients appear under [Changed values].'],
      ['Press [Next event] twice.', 'This time nothing holds the power down. It stops at 14.95 s, because fission power went over 118.0% and the reactor scrammed by itself.'],
      ['Choose [Compare].', 'The values before and after the rebuild appear side by side, at the same time on the clock. To put the coefficients back one at a time, press [Restore and restart] under [Changed values].'],
    ],
    experiments: {
      heading: 'What to look for in the 4 experiments',
      rows: [
        ['[Steady full power]', 'No operation is scheduled. The heat made balances the heat used, and reactivity stays at 0. Use this one to try [Rods], [Load] and [Pump] yourself.', 'Look for: of the 3,000 MW of heat, 1,000 MW becomes electricity. The other 2,000 MW leaves through the condenser.'],
        ['[Pull the rods a little]', 'At 10 s, the rod insertion goes from 20% to 17%.', 'Look for: thermal power rises to 108.6%, but returns to 100.0%. What changes is the temperature: the mean of the primary water goes from 308.0 ℃ to 311.2 ℃.'],
        ['[Sudden load drop]', 'At 10 s, the turbine load goes from 100% to 90%.', 'Look for: the rods do not move, yet thermal power falls to 90.1% by 2 minutes from the start, and settles at 90.0%. The unused heat warms the primary water, and warmer water lowers reactivity.'],
        ['[Pump stops]', 'At 10 s, the primary pump stops.', 'Look for: 1.13 s later the flow goes under 90.0% and the reactor scrams. Fission stops, but an hour later decay heat still gives 40 MW (1.3% of rated power). Warm water rising on its own keeps 5.3% of the rated flow moving, and it goes on carrying the heat away.'],
      ],
      note: 'In the long run, power settles where it matches the heat the turbine uses, not where the rods are. There are exceptions. With both coefficients at 0, it does not settle. When the load drops so far that the [Dump valve] lets heat out, power stays above the load by that amount: at a load of 70%, power is 75.4%. A real plant also uses the rods and boron to bring the temperature back. Reactor Lens does not calculate automatic rod control, so the temperature stays changed.',
    },
    notes: [
      'The reactor does not stop while this help is open. Close it, try something, and open it again to read on from the same place.',
      'On a narrow screen, press [More controls] for everything except [Run], [Step Back], [Step] and [Next event].',
      'If your device is set to reduce motion, only the results are shown, without the movement in between.',
    ],
  },
  screen: [
    {
      heading: 'Figures and explanation',
      rows: [
        ['[What happened]', 'Puts the time that has passed into words, using the calculated values: how thermal power changed, what changed reactivity the most, and where heat is building up. During [Run], it is rewritten at short intervals, covering everything since the last time.'],
        ['[Plant]', 'The core, pressurizer, pump, steam generator, turbine and condenser, joined by pipes. The color of water, steam and fuel is temperature, the brightness of the core is fission power, and the length of the white marks in the pipes is flow. A valve changes shape when it opens.'],
        ['[Reactivity]', 'The parts of reactivity, as bars that point left or right from 0. They show the change from the starting balance, in pcm: right is positive, left is negative. The yellow marks are the values of the [previous record].'],
        ['[Waveform]', 'The horizontal axis is time. Switch between [Power, reactivity] and [Temp., pressure], and choose a time span of [1 min], [10 min], [1 h] or [1 day]. Operations, scrams, relief valve openings and the end of the range are marked.'],
      ],
      note: 'Choose one figure to see large. The other two are shown small (not on a narrow screen). In the plant figure, the shapes and sizes, the speed of the white marks, and the positions of the rods while they fall are schematic.',
    },
    {
      heading: 'Values',
      rows: [
        ['[Changed values]', 'Lists everything that differs from the start of [Steady full power], including values you changed with the controls. Buttons put them back to standard one at a time.'],
        ['[Meters]', '[Thermal power], [Electric output], [Reactivity], [Mean fuel temp.], [Primary pressure] and [Margin to boiling], at the same moment as the figures. Below [Thermal power] are its share of rated power, fission power and decay heat.'],
        ['[Values]', 'The balance between the heat made in the time that has passed and where it went. Below it are the heat flows at this moment, the core inlet and outlet temperatures, the flow, and the conditions for an automatic scram.'],
        ['[Rebuild]', 'Changes [Doppler coefficient], [Moderator coefficient], and whether there is decay heat. Set one to 0, or turn it off, to see how the reactor behaves without that effect.'],
        ['[Compare]', 'There are 2 ways to compare. [Before the operation and now] compares the record just before the scheduled operation (or the start, if there is none), or a record you choose, with now. [Before and after rebuilding] compares the two reactors at the same time on the clock.'],
        ['[History]', 'A list of the events and of the operations you made. Press one to go to its record.'],
      ],
    },
  ],
  moving: [
    {
      heading: 'Going forward',
      rows: [
        ['[Step]', 'Goes on to the next mark of the length chosen under [Section]. With [1 s], the step after 11.13 s ends at 12 s. If a major event such as a scram happens on the way, the step ends there.'],
        ['[Next event]', 'Goes on, without showing what is in between, until the reactor scrams, the relief valve opens, or the calculated range ends. If an operation is scheduled, it stops just before it. If nothing happens, it stops at the next full hour.'],
        ['[Run] · [Pause]', 'Starts and stops continuous motion. The two buttons take the same place. While a calculation takes long, [Stop] appears there.'],
        ['[Speed]', 'The speed of [Run]: 1, 10, 100 or 1000 times real time.'],
        ['[Stop at events]', 'When this is on, [Run] stops at a scram and when the relief valve opens. It always stops at the end of the calculated range.'],
      ],
    },
    {
      heading: 'Going back',
      rows: [
        ['[Step Back]', 'Goes back to the record before this one. It also undoes the last operation.'],
        ['The history slider', 'Goes to any record that is kept. The time on its left is the oldest record kept.'],
        ['[Just before]', 'Goes to the moment before the section in which [Scram], [Relief valve] or [Range end] happened, whichever you press. Press [Step] to see that moment again.'],
        ['After going back', '[Step] and [Run] follow the records that are kept. If you change a control there, the later records are dropped, and the reactor goes on from that point.'],
      ],
      note: 'The latest 20,000 records are kept.',
    },
    {
      heading: 'Operating and rebuilding',
      rows: [
        ['[Rods] · [Load] · [Pump] · [Auto scram]', 'Controls that you can change while the reactor runs. A slider takes the value where you let go. The rods move slowly to that value, at a fixed speed. [Step Back] undoes a change.'],
        ['[Scram]', 'Drops all the control rods and stops fission. After a scram, the rods cannot be moved. Go back with [Step Back], or start again with [Reset].'],
        ['[Rebuild]', 'Properties of the reactor that cannot be changed while it runs. Enter the values and press [Restart with these values] to start again. [Rods], [Load] and [Pump] go back to their starting values, and [Auto scram] keeps its current setting.'],
        ['[Restore] · [Restore and restart]', 'Buttons under [Changed values]. [Restore] puts a control back on the spot. [Restore and restart] puts a rebuilt value back and starts again.'],
        ['[Reset]', 'Goes back to the starting state, and keeps the rebuilt values. The history is cleared. If you opened a shared URL, it goes to the starting state, not to the state in the URL.'],
      ],
    },
    {
      heading: 'Showing it to others',
      rows: [['[Copy URL]', 'Copies a URL that opens this state. On a narrow screen, it is the button with a chain. Whoever opens it gets the same experiment, rebuilt values, time, figure and [Section] length. The language, [Speed] and [Stop at events] stay as they have set them.']],
    },
    {
      heading: 'What is lost when you reload',
      rows: [
        ['After reloading', 'If you close or reload the page, it goes back to the start of [Steady full power]. If you opened a shared URL, and have not chosen another experiment or rebuilt since, it goes back to the state in the URL. To keep a state, use [Copy URL].'],
        ['Kept in a URL', 'The experiment, the rebuilt values, the current state, the view, and the [Section] length. If there was an earlier record when you copied the URL, the one just before is included, so [Step Back] works once after opening it.'],
        ['Not kept, even in a URL', 'The history before that, and the result from before the rebuild in [Compare].'],
        ['Kept without a URL', 'Japanese or English. The browser remembers it, if it is allowed to store data.'],
      ],
    },
  ],
  words: [
    {
      heading: 'Fission and reactivity',
      rows: [
        ['Fission', 'A nucleus, such as uranium, takes in a neutron and splits. Heat and new neutrons come out, and those neutrons cause the next fissions.'],
        ['Critical', 'The state in which the number of fissions neither grows nor shrinks. A reactor running steadily at rated power is critical too.'],
        ['Reactivity', 'How far the reactor is from critical. If it is held at a constant positive value, power eventually keeps rising. If it is held at a constant negative value, power eventually keeps falling. While reactivity is changing, power can fall even when reactivity is positive.'],
        ['pcm', 'The unit of reactivity. 1 pcm is one part in 100,000.'],
        ['Delayed neutrons', 'Neutrons that come out from under 1 second to over 1 minute after a fission. They are only 0.65% of all neutrons, but they make power change slowly enough for people to control.'],
        ['Prompt critical', 'The state in which the reactor is critical even without the delayed neutrons. In this calculation, that is when reactivity reaches 650 pcm. Beyond that, power jumps in an instant.'],
        ['Control rods', 'Rods that absorb neutrons. Pulling them out raises reactivity, and putting them in lowers it.'],
        ['Scram', 'Dropping all the control rods at once to stop fission. In a pressurized water reactor, it is also called a reactor trip.'],
      ],
    },
    {
      heading: 'Temperature acts back on power',
      rows: [
        ['Feedback', 'A change in power changes the temperature, and the temperature in turn changes the power.'],
        ['Doppler effect', 'When the fuel gets hotter, it absorbs neutrons more easily, and reactivity falls. When power rises, the fuel warms first, so this effect comes first.'],
        ['Moderator effect', 'Besides carrying heat, the water in the core slows neutrons down, which makes the next fission more likely. When the water warms and thins out, it slows them less, and reactivity falls. The water warms after the fuel, so this effect comes later.'],
        ['Coefficient', 'How much reactivity changes when the temperature rises by 1 ℃. The standard values are −2.5 pcm for Doppler and −20 pcm for the moderator.'],
      ],
    },
    {
      heading: 'Heat and water',
      rows: [
        ['Rated', 'Running steadily at the highest power the plant is designed for. Here it is 3,000 MWt of thermal power and 1,000 MWe of electric output.'],
        ['Thermal power', 'The heat made in the core: heat from fission plus decay heat.'],
        ['Fission power', 'The number of fissions happening now, as a share of the number at rated power. While power is changing, it differs a little from the share of thermal power. The automatic scram for high power uses this value.'],
        ['Decay heat', 'Heat that the products of fission in the fuel keep giving off after fission stops. This is why a reactor needs cooling even after it is shut down.'],
        ['Primary side · secondary side', 'The loop of water that cools the core, and the loop of steam that turns the turbine. Only heat passes between them, in the steam generator.'],
        ['Load', 'How much output is asked of the turbine. The rated value is 100%.'],
        ['Pressurizer · relief valve', 'The pressurizer is a vessel that keeps the primary pressure steady. When the pressure reaches 16.20 MPa, the relief valve opens and lets steam out. It closes when the pressure falls to 16.06 MPa.'],
        ['Dump valve', 'Opens when the secondary side goes over 292 ℃, and lets out, as steam, the heat the turbine does not use. After a scram, decay heat leaves this way too.'],
        ['Natural circulation', 'Water that keeps moving slowly after the pump stops, driven only by differences in temperature.'],
        ['Margin to boiling', 'How many more ℃ the water leaving the core can warm before it boils: the boiling point at its pressure, minus the outlet temperature.'],
      ],
    },
  ],
  about: [
    {
      heading: 'For learning only',
      rows: [
        ['What it is not for', 'This is a simple calculation for learning. It cannot be used to judge the safety of a real reactor, or to run one.'],
        ['What it leaves out', 'It does not deal with real power plants, or with accidents that have happened. It does not argue for or against nuclear power. It only explains how a reactor works.'],
      ],
    },
    {
      heading: 'What is calculated',
      rows: [
        ['Reactivity', 'The sum of 3 parts: the rods, Doppler and the moderator.'],
        ['Fission power', 'The core is treated as 1 point, with the delayed neutrons in 6 groups.'],
        ['Decay heat', 'The sum of 9 groups that die away at different speeds.'],
        ['Heat', 'Calculated with 3 temperatures: the fuel, the primary water, and the secondary side of the steam generator. [Values] shows the balance of the heat made, taken out and stored.'],
        ['Pressure and flow', 'The pressure comes from the expansion of the water and the work of the spray, the heater and the relief valve. The flow comes from the force of the pump and the lift of the warm water.'],
      ],
      note: 'The calculation goes 5 milliseconds at a time. The same operations give the same values at the same time, whatever you choose under [Speed] and [Section].',
    },
    {
      heading: 'What is not calculated',
      rows: [
        ['Places within the core', 'Only the averages of power and temperature over the core are calculated.'],
        ['Automatic rod control', 'A real pressurized water reactor uses the rods and boron to match the primary temperature to the power. Here nothing does that, so the temperature stays high after the load drops.'],
        ['Xenon and boron', 'Things that change reactivity over a long time are not included.'],
        ['Finer points of water and metal', 'The time the water takes to go around the primary side, the heat stored in the metal, the heat from the pump, and the change of specific heat with temperature are not included.'],
        ['Water in and out of the pressurizer', 'The heat this water carries, and the water gained or lost through the spray, the heater and the relief valve, are not included. Their effect on the pressure is.'],
        ['Efficiency', 'It is simply set so that 33.3% of the heat the turbine uses becomes electricity.'],
        ['Beyond the end of the range', 'Damage to the core and the movement of radioactive material are not calculated. The calculation ends at the points in the next table.'],
      ],
    },
    {
      heading: 'Where the calculation ends',
      rows: [
        ['Boiling', 'The water leaving the core reaches its boiling point. The primary side is calculated as water only.'],
        ['Pressure', 'The primary pressure reaches 17.34 MPa, where the safety valves of the pressurizer open. The safety valves are not calculated.'],
        ['Pressurizer', 'Only 1 m³ of water, or of steam, is left. The pressure beyond this cannot be found with this calculation.'],
        ['Prompt critical', 'Reactivity reaches 650 pcm. A calculation that treats the core as 1 point cannot show the jump beyond it.'],
        ['Fuel temperature', 'The mean reaches the limit set here, 1,500 ℃.'],
      ],
    },
    {
      heading: 'Values with a source',
      rows: [
        ['Delayed neutrons', 'The shares and speeds of the 6 groups are from LA-11534-T, table E-I (uranium-235).'],
        ['Decay heat', 'Fitted to the table of ANS-5.1 (1973). Up to 1 day after shutdown, the difference from the table is under 2%.'],
        ['The reactor itself', 'The mean fuel temperature of 650 ℃, the heat capacity of the fuel, the Doppler coefficient, the neutron generation time, the amounts of water in the primary side and the pressurizer, the effect of a scram and its 2.3 s fall, and the pressure of the safety valves are taken or worked out from NEA/NSC/DOC(99)8.'],
        ['Pressure and temperature settings', 'The automatic scram at 16.55 MPa and 12.96 MPa, the opening pressure of the relief valve, and the pressures for the spray and the heater are from training material of the U.S. Nuclear Regulatory Commission (NRC). The opening temperature of the dump valve follows the temperature at which the same material has the plant wait at 0 power.'],
        ['Properties of water and steam', 'From the international formulation IAPWS-IF97.'],
      ],
      note: 'The links to the sources are in “More details” below.',
    },
    {
      heading: 'Placeholder values',
      rows: [
        ['Reactivity', 'The share of delayed neutrons, 650 pcm; the moderator coefficient, −20 pcm/K; and the moving rods: an effect of 4,000 pcm, and a speed of 190 s from end to end.'],
        ['Heat and flow', 'The heat capacity of the secondary side, 900 MJ/K; the 10 s for the flow to halve after the pump stops, without the lift of the warm water; the height of 10 m that sets that lift; and how much less easily heat passes when the flow falls.'],
        ['Pressurizer', 'The strength of the spray, the heater and the relief valve, and the closing pressure of the relief valve.'],
        ['Turbine and dump valve', 'The efficiency, how fast the load changes, and how much heat the dump valve lets out.'],
        ['Conditions and limits', 'The automatic scram at a fission power of 118% and at a flow of 90%, and the fuel temperature limit of 1,500 ℃.'],
      ],
      note: 'Placeholder values were chosen to be of the right size. They are not values of a real plant. The outcomes of the 4 experiments stay the same in every combination of 12 values, such as the coefficients and heat capacities, raised or lowered by 20%.',
    },
  ],
};
