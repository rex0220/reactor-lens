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
    intro: 'Reactor Lens lets you step a pressurized water reactor or a boiling water reactor forward and back in time, and see how reactivity, temperature and pressure push on each other to set its power. It is a simple calculation for learning. It cannot be used to judge the safety of a real reactor, or to run one.',
    before: 'You can follow these steps from the first screen. If [Pull the rods a little] is already selected, choose another experiment first.',
    steps: [
      ['In the experiment menu at the top of the screen, choose [Pull the rods a little] under [Pressurized water (PWR)].', 'A reactor running at its rated power appears, at its starting state. [Thermal power] is 3,000 MWt. [What happened] tells you about the operation scheduled at 10 s.'],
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
      pwr: {
        heading: 'What to look for in the 7 pressurized water experiments',
        rows: [
          ['[Steady full power]', 'No operation is scheduled. The heat made balances the heat used, and reactivity stays at 0. Use this one to try [Rods], [Load] and [Pump] yourself.', 'Look for: of the 3,000 MW of heat, 1,000 MW becomes electricity. The other 2,000 MW leaves through the condenser.'],
          ['[Pull the rods a little]', 'At 10 s, the rod insertion goes from 20% to 17%.', 'Look for: thermal power rises to 108.6%, but returns to 100.0%. What changes is the temperature: the mean of the primary water goes from 308.0 ℃ to 311.2 ℃.'],
          ['[Sudden load drop]', 'At 10 s, the turbine load goes from 100% to 90%.', 'Look for: the rods do not move, yet thermal power falls to 90.1% by 2 minutes from the start, and settles at 90.0%. The unused heat warms the primary water, and warmer water lowers reactivity.'],
          ['[Pump stops]', 'At 10 s, the primary pump stops.', 'Look for: 1.13 s later the flow goes under 90.0% and the reactor scrams. Fission stops, but an hour later decay heat still gives 40 MW (1.3% of rated power). Warm water rising on its own keeps 5.3% of the rated flow moving, and it goes on carrying the heat away.'],
          ['[Xenon after shutdown]', 'At 10 s, all the control rods drop (a scram). This experiment calculates xenon and boron too. In [Waveform] above the figure, choose [Xenon] and a time span of [10 min]. Then press [Step] twice with [10 min] under [Section]. After that, change to [1 h] under [Section] and a time span of [2 days], and go on.', 'Look for: as the fuel and the water cool, the reactivity with all rods out rises from +195 pcm at the start to +1,324 pcm. Then xenon builds up. At 2.8 hours that value goes under 0, and the reactor could not go critical even with all rods out. The bottom is −753 pcm, at 8 hours. As the xenon decays, it could go critical again from 15.7 hours.'],
          ['[A day at lower load]', 'At 10 s, the turbine load goes from 100% to 90%. The operation is the same as in [Sudden load drop], but xenon and boron are calculated too. Press [Step] twice with [10 min] under [Section]. After that, change to [1 h] and go on.', 'Look for: thermal power stays at 90.0% from 1 hour on, yet the temperature of the primary water keeps moving. Its mean falls from 311.4 ℃ at 10 minutes to 306.8 ℃ at 4 hours, and rises to 313.4 ℃ by 1 day. Xenon builds up and then falls, and the change in temperature cancels it. With [Boron], you can make this swing smaller.'],
          ['[Dilute the boron]', 'At 10 s, the target concentration of boron goes from 800 ppm to 790 ppm. This experiment calculates xenon and boron too.', 'Look for: the primary water is replaced little by little, and the concentration reaches the target after 6.3 minutes. Reactivity goes up, but, as in [Pull the rods a little], what changes is the temperature. Even at its highest, thermal power is 100.7%, and at 10 minutes it is back at 100.0%. The mean of the primary water goes from 308.0 ℃ to 311.6 ℃.'],
        ],
        note: 'In a pressurized water reactor, in the long run, power settles where it matches the heat the turbine uses, not where the rods are. There are exceptions. With both coefficients at 0, it does not settle. When the load drops so far that the [Dump valve] lets heat out, power stays above the load by that amount: at a load of 70%, power is 75.4%. A real plant also uses the rods and boron to bring the temperature back. Reactor Lens does not calculate automatic rod control. So, in the experiments that do not calculate xenon, the temperature stays changed. In those that do, it then moves again, over many hours.',
      },
      bwr: {
        heading: 'What to look for in the 4 boiling water experiments',
        rows: [
          ['[Steady full power]', 'No operation is scheduled. In a boiling water reactor, water boils inside the reactor, and that steam goes straight to the turbine. Use this one to try [Flow], or to turn [Pressure control] off and try [Valve].', 'Look for: 35.4% of the core is steam bubbles, called voids. When this void fraction changes, reactivity changes. In this experiment the voids and the pressure do not move, and reactivity stays at 0.'],
          ['[Lower the core flow]', 'At 10 s, the recirculation flow, which pushes water through the core, starts to go down. It goes from 100% to 60% over 40 s.', 'Look for: the rods do not move, yet thermal power falls to 63.5%, and settles at 67.7%. With less flow there are more voids, and reactivity falls. As the power falls, the fuel cools from 700.0 ℃ to 565.5 ℃, and that brings reactivity back. The void fraction goes from 35.4% to 37.9% and stays there, while [Total] returns to 0.'],
          ['[Pressure control off]', 'At 10 s, [Pressure control], which moves the valve to follow the pressure, is turned off, and the turbine valve closes slowly to 95%.', 'Look for: the way out for the steam gets narrower, yet thermal power rises to 108.9%. The steam that cannot leave raises the pressure, the voids shrink, and reactivity goes up. The pressure goes over 7.290 MPa and the reactor scrams, 22.38 s after the operation. In [Sudden load drop], in the pressurized water reactor, the unused heat lowered the power. Here it does the opposite, so the valve normally follows the pressure all the time.'],
          ['[Positive void effect]', 'In ordinary boiling water reactors [Void coefficient] is negative, and the standard value is −100 pcm/%. This is an imaginary reactor with +100 pcm/%. At 10 s, the rod insertion goes from 15% to 14.5%.', 'Look for: more power makes more voids, and more voids raise the power further. 8.85 s later, fission power goes over 118.0% and the reactor scrams. Under [Rebuild], set [Void coefficient] back to −100: with the same operation, thermal power rises no higher than 103.2%, and settles at 100.8%. A positive value does not always mean that power keeps rising, though. At +10, the warming fuel lowers reactivity by more than the voids raise it, and power settles at 103.4%.'],
        ],
        note: 'In a boiling water reactor, [Pressure control] moves the valve, so the heat the turbine uses follows the power. When you pull the rods or change the flow, power settles at a different level from the start. It does not return to where it was, as it does in a pressurized water reactor.',
      },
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
        ['[What happened]', 'Puts the time that has passed into words, using the calculated values: how thermal power changed, what changed reactivity the most, and where heat is building up. For a boiling water reactor, it also tells you why the pressure and the void fraction changed. In the experiments that calculate xenon, it also tells you how xenon is moving and, after a scram, whether the reactor could go critical with all rods out. During [Run], it is rewritten at short intervals, covering everything since the last time.'],
        ['[Plant]', 'The reactor, turbine and condenser, joined by pipes. A pressurized water reactor also has a pressurizer, a pump and a steam generator. In a boiling water reactor, the steam goes from the reactor straight to the turbine. The color of water, steam and fuel is temperature, the brightness of the core is fission power, and the length of the white marks in the pipes is flow. The circles in the core of a boiling water reactor are voids, and their total area is the void fraction. The relief valve and others like it change shape when they open.'],
        ['[Reactivity]', 'The parts of reactivity, as bars that point left or right from 0. They show the change from the starting balance, in pcm: right is positive, left is negative. The yellow marks are the values of the [previous record]. A boiling water reactor has [Voids] in place of [Moderator]. The experiments that calculate xenon and boron have bars for them too. The outlined bar, [Rods out], is the value with all rods out, and is not part of [Total].'],
        ['[Waveform]', 'The horizontal axis is time. Switch between [Power, reactivity] and [Temp., pressure] ([Temp., pres., void] for a boiling water reactor), and choose a time span of [1 min], [10 min], [1 h], [1 day] or [2 days]. In the experiments that calculate xenon, you can also choose [Xenon], which shows the amounts of iodine and xenon and the reactivity with all rods out. Operations, scrams, relief valve openings, the end of the range, and the times when it changes whether the reactor could go critical with all rods out are marked.'],
      ],
      note: 'Choose one figure to see large. The other two are shown small (not on a narrow screen). In the plant figure, the shapes and sizes and the speed of the white marks are schematic. So are the positions of falling rods in the pressurized water reactor, and the water surface and the larger bubbles near the top in the boiling water reactor.',
    },
    {
      heading: 'Values',
      rows: [
        ['[Changed values]', 'Lists everything that differs from the start of [Steady full power] of the same reactor type, including values you changed with the controls. Boron is compared with the concentration at the start of the experiment. Buttons put them back to standard one at a time.'],
        ['[Meters]', '[Thermal power], [Electric output], [Reactivity], [Mean fuel temp.], [Primary pressure] and [Margin to boiling], at the same moment as the figures. For a boiling water reactor, the last two are [Reactor pressure] and [Void fraction]. Below [Thermal power] are its share of rated power, fission power and decay heat.'],
        ['[Values]', 'The balance between the heat made in the time that has passed and where it went. Below it are the heat flows at this moment, the flow, and the conditions for an automatic scram. A pressurized water reactor also shows the core inlet and outlet temperatures. A boiling water reactor shows the opening of the turbine valve, and the void fraction it would settle at if things stayed as they are. The experiments that calculate xenon also show the amounts of iodine and xenon, how xenon is changing, and the boron concentration.'],
        ['[Rebuild]', 'Changes [Doppler coefficient], [Moderator coefficient] ([Void coefficient] for a boiling water reactor), and whether there is decay heat. Set one to 0, or turn it off, to see how the reactor behaves without that effect.'],
        ['[Compare]', 'There are 2 ways to compare. [Before the operation and now] compares the record just before the scheduled operation (or the start, if there is none), or a record you choose, with now. [Before and after rebuilding] compares the two reactors at the same time on the clock.'],
        ['[History]', 'A list of the events and of the operations you made. Press one to go to its record.'],
      ],
    },
  ],
  moving: [
    {
      heading: 'Going forward',
      rows: [
        ['[Step]', 'Goes on to the next mark of the length chosen under [Section]. With [1 s], the step after 11.13 s ends at 12 s. If a major event such as a scram happens on the way, the step ends there. In the experiments that calculate xenon, a step also ends when it changes whether the reactor could go critical with all rods out.'],
        ['[Next event]', 'Goes on, without showing what is in between, until the reactor scrams, the relief valve opens, or the calculated range ends. If an operation is scheduled, it stops just before it. If nothing happens, it stops at the next full hour. In the experiments that calculate xenon, it also stops when the reactor could no longer go critical even with all rods out, and when it could again. If nothing happens there, it goes on to the next full 24 hours.'],
        ['[Run] · [Pause]', 'Starts and stops continuous motion. The two buttons take the same place. While a calculation takes long, [Stop] appears there.'],
        ['[Speed]', 'The speed of [Run]: 1, 10, 100 or 1000 times real time.'],
        ['[Stop at events]', 'When this is on, [Run] stops at a scram and when the relief valve opens. In the experiments that calculate xenon, it also stops when it changes whether the reactor could go critical with all rods out. It always stops at the end of the calculated range.'],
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
        ['[Rods] · [Auto scram]', 'Controls that you can change while the reactor runs. A slider takes the value where you let go. The rods move slowly to that value, at a fixed speed. [Step Back] undoes a change.'],
        ['[Load] · [Pump]', 'Controls of the pressurized water reactor only. [Load] is the output asked of the turbine, and [Pump] turns the pump of the primary water on and off. A slider changes its speed too.'],
        ['[Flow] · [Pressure control] · [Valve]', 'Controls of the boiling water reactor only. [Flow] is the recirculation flow. It can be set from 60% to 102%, and moves by 1% each second. [Valve] is the valve for the steam going to the turbine. [Pressure control] normally moves it, so turn [Pressure control] off before you move it yourself.'],
        ['[Boron]', 'A control that appears only in the experiments that calculate xenon and boron. The number on the left is the concentration now, and the box on the right is the target, both in ppm. Type a whole number from 1 to 2,000 and press Enter, or use the buttons that change it by 10. The concentration moves slowly to the target as the primary water is replaced. The lower it is, the longer it takes to dilute it further. It works after a scram too.'],
        ['[Scram]', 'Puts in all the control rods at once and stops fission. They drop from above in a pressurized water reactor, and go in from below in a boiling water reactor. After a scram, the rods cannot be moved. In a boiling water reactor, the valve cannot be moved either. Go back with [Step Back], or start again with [Reset].'],
        ['[Rebuild]', 'Properties of the reactor that cannot be changed while it runs. Enter the values and press [Restart with these values] to start again. What you changed with the controls goes back to its starting value. Only [Auto scram] keeps its current setting.'],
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
        ['After reloading', 'If you close or reload the page, it goes back to the start of [Steady full power] of the pressurized water reactor. If you opened a shared URL, and have not chosen another experiment or rebuilt since, it goes back to the state in the URL. To keep a state, use [Copy URL].'],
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
        ['Scram', 'Putting in all the control rods at once to stop fission. In a pressurized water reactor, it is also called a reactor trip.'],
      ],
    },
    {
      heading: 'Temperature and voids act back on power',
      rows: [
        ['Feedback', 'A change in power changes the temperature or the voids, and these in turn change the power.'],
        ['Doppler effect', 'When the fuel gets hotter, it absorbs neutrons more easily, and reactivity falls. When power rises, the fuel warms first, so this effect comes first.'],
        ['Moderator effect', 'Besides carrying heat, the water in the core slows neutrons down, which makes the next fission more likely. When the water thins out, it slows them less, and reactivity falls. In a pressurized water reactor, the water thins out when it warms. It warms after the fuel, so this effect comes later. In a boiling water reactor, it thins out when there are more voids.'],
        ['Coefficient', 'How much reactivity changes when the temperature rises by 1 ℃. The standard values for the pressurized water reactor are −2.5 pcm for Doppler and −20 pcm for the moderator. The boiling water reactor has −1.8 pcm for Doppler, and, in place of the moderator coefficient, a void coefficient that goes with the void fraction.'],
      ],
    },
    {
      heading: 'Reactivity that changes over hours',
      rows: [
        ['Iodine and xenon', 'Both are products of fission. Iodine turns into xenon, and takes 6.6 hours to fall by half. Xenon absorbs neutrons well, so reactivity falls as it builds up. Xenon decays by itself (by half in 9.1 hours), and it is also used up when it absorbs neutrons.'],
        ['Iodine pit', 'The time after a shutdown in which reactivity falls and then comes back. After the shutdown, hardly any xenon is used up by absorbing neutrons, while the iodine that is left goes on making more. When the iodine has run low and xenon decays faster than it is made, the xenon starts to fall, and reactivity comes back.'],
        ['Boron', 'A substance that absorbs neutrons. It is dissolved in the primary water. Its concentration is given in ppm: 1 ppm is one part in 1,000,000 by weight. Diluting it by 1 ppm raises reactivity by 8 pcm. It works far more slowly than the rods.'],
        ['Reactivity with all rods out', 'The reactivity if all the control rods were out, with the temperatures, xenon and boron as they are now. If it is negative, the reactor cannot go critical even with all rods out. It does not mean that pulling all of them out is acceptable.'],
      ],
    },
    {
      heading: 'Heat and power',
      rows: [
        ['Rated', 'Running steadily at the highest power the plant is designed for. Here, for both reactor types, it is 3,000 MWt of thermal power and 1,000 MWe of electric output.'],
        ['Thermal power', 'The heat made in the core: heat from fission plus decay heat.'],
        ['Fission power', 'The number of fissions happening now, as a share of the number at rated power. While power is changing, it differs a little from the share of thermal power. The automatic scram for high power uses this value.'],
        ['Decay heat', 'Heat that the products of fission in the fuel keep giving off after fission stops. This is why a reactor needs cooling even after it is shut down.'],
      ],
    },
    {
      heading: 'Terms for the pressurized water reactor (PWR)',
      rows: [
        ['Pressurized water reactor', 'A type that keeps the water in the core under high pressure, so that it carries the heat without boiling. That heat turns other water into steam, which turns the turbine.'],
        ['Primary side · secondary side', 'The loop of water that cools the core, and the loop of steam that turns the turbine. Only heat passes between them, in the steam generator.'],
        ['Load', 'How much output is asked of the turbine. The rated value is 100%.'],
        ['Pressurizer · relief valve', 'The pressurizer is a vessel that keeps the primary pressure steady. When the pressure reaches 16.20 MPa, the relief valve opens and lets steam out. It closes when the pressure falls to 16.06 MPa.'],
        ['Dump valve', 'Opens when the secondary side goes over 292 ℃, and lets out, as steam, the heat the turbine does not use. After a scram, decay heat leaves this way too.'],
        ['Natural circulation', 'Water that keeps moving slowly after the pump stops, driven only by differences in temperature.'],
        ['Margin to boiling', 'How many more ℃ the water leaving the core can warm before it boils: the boiling point at its pressure, minus the outlet temperature.'],
      ],
    },
    {
      heading: 'Terms for the boiling water reactor (BWR)',
      rows: [
        ['Boiling water reactor', 'A type that boils water in the core and turns the turbine with that steam. After the turbine, the steam turns back into water in the condenser, and goes into the reactor again.'],
        ['Void fraction', 'The share of the volume of the core taken up by steam bubbles, or voids. At rated power it is 35.4%. It goes up when the power goes up, and down when the flow or the pressure goes up.'],
        ['Void coefficient', 'How much reactivity changes when the void fraction rises by 1 percentage point. The standard value is −100 pcm. It is negative, so more voids mean less reactivity.'],
        ['Recirculation flow', 'The size of the flow that a pump pushes through the core. More flow means fewer voids, and reactivity goes up. Less flow does the opposite. It changes the power without moving the rods.'],
        ['Pressure control', 'Opens the turbine valve when the pressure rises, and closes it when the pressure falls, to keep the pressure almost constant. Without it, a rise in pressure means fewer voids and more power, and the pressure rises further.'],
        ['Relief valve', 'In the boiling water reactor, it starts to open when the pressure goes over 7.72 MPa, and is fully open at 7.86 MPa. As the pressure falls, it closes.'],
        ['Bypass valve', 'Sends steam to the condenser without passing it through the turbine. After a scram, decay heat leaves this way.'],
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
        ['Reactivity', 'For the pressurized water reactor, the sum of 3 parts: the rods, Doppler and the moderator. In [Xenon after shutdown], [A day at lower load] and [Dilute the boron], it is the sum of 5 parts, with xenon and boron added. For the boiling water reactor, the sum of 3 parts: the rods, Doppler and the voids.'],
        ['Xenon and boron', 'The amounts of iodine and xenon come from what fission makes, what decays, and what is used up by absorbing neutrons. The boron concentration comes from how fast the primary water is replaced.'],
        ['Fission power', 'The core is treated as 1 point, with the delayed neutrons in 6 groups.'],
        ['Decay heat', 'The sum of 9 groups that die away at different speeds.'],
        ['Heat (PWR)', 'Calculated with 3 temperatures: the fuel, the primary water, and the secondary side of the steam generator.'],
        ['Pressure and flow (PWR)', 'The pressure comes from the expansion of the water and the work of the spray, the heater and the relief valve. The flow comes from the force of the pump and the lift of the warm water.'],
        ['Heat and pressure (BWR)', 'Calculated with the fuel temperature and the pressures of the steam and the water in the reactor. The pressure rises when the core makes more steam than the valves let out. The steam through a valve is proportional to its opening and to the pressure.'],
        ['Voids (BWR)', 'The mean void fraction of the core comes from the heat passed to the water, the recirculation flow and the pressure. It follows the heat and the flow with a short delay.'],
      ],
      note: '[Values] shows the balance of the heat made, taken out and stored. The calculation goes 5 milliseconds at a time. The same operations give the same values at the same time, whatever you choose under [Speed] and [Section].',
    },
    {
      heading: 'What is not calculated',
      rows: [
        ['Places within the core', 'Only the averages of power and temperature over the core are calculated.'],
        ['Automatic rod control', 'A real pressurized water reactor uses the rods and boron to match the primary temperature to the power. Here nothing does that. In the experiments that do not calculate xenon, the temperature stays high after the load drops. In those that do, it then moves over many hours, and can go below where it started.'],
        ['Xenon and boron in 4 PWR experiments', 'They are not calculated in [Steady full power], [Pull the rods a little], [Sudden load drop] and [Pump stops]. What to look for in them happens within 1 hour, and xenon would hardly change the thermal power in that time. The longer you go on, the more they differ from a real reactor.'],
        ['Xenon and boron in the BWR', 'They are not calculated in any of the 4 experiments. What to look for in them happens within 10 minutes of the start. In a boiling water reactor, thermal power changes when xenon does, so the longer you go on, the more they differ from a real reactor.'],
        ['Samarium', 'Another product of fission that absorbs neutrons, as xenon does. It is not included.'],
        ['Xenon on one side of the core', 'In a large core, xenon can build up on one side, and the place where power is highest can move back and forth over many hours. Only the averages over the core are calculated, so this does not happen here.'],
        ['Boron and the coefficients', 'In a real reactor, more boron makes the moderator coefficient weaker, and the effect of boron itself changes too. Here both stay the same at any concentration.'],
        ['How boron mixes', 'The delay before the added water mixes through the whole primary side is not included. The concentration is always the same everywhere.'],
        ['Fuel burnup', 'As the fuel is used, what it is made of changes, and reactivity changes with it. Here the fuel always stays as it was at the start.'],
        ['Finer points of water and metal', 'For the pressurized water reactor, the time the water takes to go around the primary side, the heat stored in the metal, the heat from the pump, and the change of specific heat with temperature are not included. For the boiling water reactor too, the heat stored in the metal and the heat from the pump are not included.'],
        ['Water in and out of the pressurizer', 'The heat this water carries, and the water gained or lost through the spray, the heater and the relief valve, are not included. Their effect on the pressure is.'],
        ['Efficiency', 'It is simply set so that 33.3% of the heat the turbine uses becomes electricity.'],
        ['Beyond the end of the range', 'Damage to the core and the movement of radioactive material are not calculated. The calculation ends at the points listed under “Where the calculation ends”.'],
      ],
    },
    {
      heading: 'What is not calculated for the boiling water reactor (BWR)',
      rows: [
        ['Water level and feedwater', 'The water level in the reactor is not calculated. As much water as the steam that leaves comes in, always at the same temperature. The change in temperature of the water entering the core, while the flow or the power is changing, is not included either.'],
        ['Voids from place to place', 'There are more voids toward the top of the core. Here reactivity comes only from the mean over the core.'],
        ['How the void coefficient changes', 'In a real reactor, it changes with the void fraction and with fuel burnup. Here it always stays the same.'],
        ['Pressure waves', 'The time a change in pressure takes to travel through the steam pipes and the reactor is not included.'],
        ['A sudden closing of the turbine valve', 'The height of the power peak would depend strongly on a placeholder value, how easily the voids shrink, so this is left out. That is why the valve only moves slowly.'],
        ['Swings in power at low flow', 'They cannot be found without calculating, height by height, the time the voids take to rise through the core, so they are left out. That is why the flow cannot go below 60%.'],
      ],
    },
    {
      heading: 'Where the calculation ends',
      rows: [
        ['Boiling (PWR)', 'The water leaving the core reaches its boiling point. The primary side is calculated as water only.'],
        ['Pressure (PWR)', 'The primary pressure reaches 17.34 MPa, where the safety valves of the pressurizer open. The safety valves are not calculated.'],
        ['Pressurizer (PWR)', 'Only 1 m³ of water, or of steam, is left. The pressure beyond this cannot be found with this calculation.'],
        ['Pressure (BWR)', 'The reactor pressure reaches 8.58 MPa, where the safety valves open, or falls to 6.00 MPa. The safety valves are not calculated, and the formulas for water and steam were not fitted to lower pressures.'],
        ['Prompt critical', 'Reactivity reaches 650 pcm. A calculation that treats the core as 1 point cannot show the jump beyond it.'],
        ['Fuel temperature', 'The mean reaches the limit set here, 1,500 ℃.'],
      ],
    },
    {
      heading: 'Values with a source',
      rows: [
        ['Delayed neutrons', 'The shares and speeds of the 6 groups are from LA-11534-T, table E-I (uranium-235).'],
        ['Decay heat', 'Fitted to the table of ANS-5.1 (1973). Up to 1 day after shutdown, the difference from the table is under 2%.'],
        ['The reactor itself (PWR)', 'The mean fuel temperature of 650 ℃, the heat capacity of the fuel, the Doppler coefficient, the neutron generation time, the amounts of water in the primary side and the pressurizer, the effect of a scram and its 2.3 s fall, and the pressure of the safety valves are taken or worked out from NEA/NSC/DOC(99)8.'],
        ['Pressure and temperature settings (PWR)', 'The automatic scram at 16.55 MPa and 12.96 MPa, the opening pressure of the relief valve, and the pressures for the spray and the heater are from training material of the U.S. Nuclear Regulatory Commission (NRC). The opening temperature of the dump valve follows the temperature at which the same material has the plant wait at 0 power.'],
        ['Iodine and xenon', 'The half-lives, and the shares made by fission, are from the same training material of the NRC. The effect of 2,850 pcm in balance at rated power, and how fast xenon is used up by absorbing neutrons, were fitted to its figures.'],
        ['Boron', 'The effect, −8 pcm for each ppm, was chosen from the range in a design report of a pressurized water reactor submitted to the NRC. The primary water is replaced at 12% per hour to dilute it, and at 3% per hour, with water of 7,000 ppm, to add boron. These were worked out from the flows in training material of the NRC.'],
        ['The reactor itself (BWR)', 'The mean fuel temperature of 700 ℃, the heat capacity of the fuel, the neutron generation time, the share of steam at the core outlet, the amount of water, the starting position of the rods, how they move in the 3.08 s of a scram, and the relief, safety and bypass valves are taken or worked out from NEA/NSC/DOC(2001)1. That reactor is of a different size, so amounts were scaled by thermal power.'],
        ['Coefficients and settings (BWR)', 'The Doppler coefficient of −1.8 pcm/K, the void coefficient of −100 pcm/%, the rated pressure of 7.03 MPa, the range of the pressure control, and the automatic scram at a fission power of 118% and at 7.29 MPa are from training material of the NRC for boiling water reactors.'],
        ['Properties of water and steam', 'From the international formulation IAPWS-IF97.'],
      ],
      note: 'The links to the sources are in “More details” below.',
    },
    {
      heading: 'Placeholder values',
      rows: [
        ['For both reactor types', 'The share of delayed neutrons, 650 pcm; the efficiency; the speed of the rods, 190 s from end to end; and the fuel temperature limit of 1,500 ℃.'],
        ['Reactivity (PWR)', 'The moderator coefficient, −20 pcm/K; and the effect of the moving rods, 4,000 pcm.'],
        ['Heat and flow (PWR)', 'The heat capacity of the secondary side, 900 MJ/K; the 10 s for the flow to halve after the pump stops, without the lift of the warm water; the height of 10 m that sets that lift; and how much less easily heat passes when the flow falls.'],
        ['Pressurizer (PWR)', 'The strength of the spray, the heater and the relief valve, and the closing pressure of the relief valve.'],
        ['Turbine and dump valve (PWR)', 'How fast the load changes, and how much heat the dump valve lets out.'],
        ['Conditions for a scram (PWR)', 'A fission power of 118%, and a flow of 90%.'],
        ['Voids (BWR)', 'The ratio of the speeds of steam and water, 1.33, was fitted to the void fraction at the start of a test in NEA/NSC/DOC(2001)1. How much the voids shrink when the pressure changes was fitted to the power peak of the same test. A good fit does not prove that the formulas are right. The delay of the voids, 0.7 s, is an estimate.'],
        ['Steam and valves (BWR)', 'The volume of steam, 280 m³; the 1 s for the steam and the water to come to the same pressure; the valve delay of 0.3 s and its largest opening of 110%; and the speeds of the valve moved by hand, 0.25% per second, and of the flow, 1% per second.'],
        ['Rods (BWR)', 'The effect of all the rods, 10,000 pcm.'],
      ],
      note: 'Placeholder values were chosen to be of the right size. They are not values of a real plant. The outcomes of the experiments were checked in every combination of 12 values, such as the coefficients and heat capacities, raised or lowered by 20%. In the 7 pressurized water experiments, the outcomes stay the same. In the 4 boiling water experiments, whether the reactor settles or scrams stays the same too. In [Pressure control off], though, some combinations scram on fission power, not on pressure. In [Positive void effect], the void coefficient of +100 was not raised or lowered.',
    },
  ],
};
