Timing test on your graphics card (about 15 minutes of your time)

1. Unpack the zip (right-click, "Extract All") to the desktop. About 5 GB of free space is needed.
2. Double-click run.bat. A black window says what it is doing and how long it will take.
3. It checks your graphics card against known values, then renders one picture for 5 minutes to measure its speed.
   Some steps show nothing for several minutes: leave the window open.
4. When it says "Done" or "STOPPED", send back the folder named "results".

Keep the PC awake while it runs. The window warns if the PC would go to sleep; in that case open
Settings > System > Power and set Sleep to "Never", and set it back afterwards. The program changes no settings.

Later, only when asked: batch.bat renders the pictures listed in batch.json, for hours. You can close the window or
restart the PC at any time; double-click batch.bat again and it goes on where it was.

What it does not do: it installs nothing, needs no internet and no administrator rights, sends nothing anywhere, and
leaves a Blender you have installed alone. No photos are inside. The results hold the pictures it rendered and the name
of the processor, graphics card and memory size. To remove it, delete the folder.

The room pictures and textures in "assets" are from polyhaven.com (licence CC0, see assets\LICENCE.txt).
