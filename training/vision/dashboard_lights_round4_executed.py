#!/usr/bin/env python
# coding: utf-8

# # Dashboard warning lights - round 4 (Colab)
# 
# This round changes the **data**, not the model:
# 
# 1. **Clean originals.** Every image now comes from `hfgf.v1i.yolov11.zip`, which holds the un-augmented originals of your dataset. Round 2 trained and tested on Roboflow copies that were rotated, mirrored, blurred and noised in advance.
# 2. **Corrected labels.** 8 verified fixes (wrong classes, two missing labels) and 4 duplicated boxes removed.
# 3. **Hard negatives.** Close-up photos of other dashboard symbols (door open, low fuel, power steering, lane departure, washer fluid, seat belt) are added with no labels, so the model learns to leave them alone.
# 4. **Same validation and test photos as before** (18 and 31), now upright and un-augmented.
# 
# The round-2 model scores **precision 73.9% / recall 76.2% on validation** and **69.6% / 67.5% on test** on this clean data. Those are the numbers to beat.
# 
# Runtime > Change runtime type > **T4 GPU**.

# In[1]:


get_ipython().system('pip install -q ultralytics')
import torch, ultralytics
assert torch.cuda.is_available(), "Enable a GPU runtime first"
print(torch.cuda.get_device_name(0), "| ultralytics", ultralytics.__version__)


# ## 1. Settings and upload
# 
# In the upload dialog select:
# 
# - **`hfgf.v1i.yolov11.zip`** (required, about 115 MB)
# - the round-2 **`best.pt`** (optional: training starts from it and needs fewer epochs)
# - any **other YOLO-format zip** of labelled dashboard photos (optional: it is added to training, see section 3)

# In[2]:


from pathlib import Path
import json, re, random, shutil, zipfile
import yaml

ROOT = Path("/content")
SEED = 42
IMGSZ = 960
BATCH = 8
N_SHEETS = 300          # flat icon sheets kept (of 500)
REAL_COPIES = 4         # each real training photo is listed this many times
FRACTION = 1.0          # share of the training set used per epoch


# In[3]:


from google.colab import files

up = files.upload()
zips = [k for k in up if k.lower().endswith(".zip")]
pts = [k for k in up if k.lower().endswith(".pt")]
main = [k for k in zips if "hfgf" in k.lower()]
assert main, "hfgf.v1i.yolov11.zip was not uploaded"
SRC = ROOT / "hfgf"
zipfile.ZipFile(main[0]).extractall(SRC)
EXTRA_ZIPS = [str(Path(k).resolve()) for k in zips if k != main[0]]
WARM = str(Path(pts[0]).resolve()) if pts else None
print("dataset:", sorted(p.name for p in SRC.iterdir()))
print("extra zips:", EXTRA_ZIPS or "none")
print("starting weights:", WARM or "yolo11s.pt (COCO)")


# In[4]:


EPOCHS, PATIENCE = (30, 12) if WARM else (45, 15)
print("epochs", EPOCHS, "| patience", PATIENCE)


# ## 2. Embedded lists
# 
# Which photos are validation and test, the corrected label files, and the screened negative images. Do not edit.

# In[5]:


VAL_BASES = ["3d-render-extreme-closeup-illuminated-260nw-526330849_jpg", "Screenshot-2022-05-18-100142_png", "Screenshot-2022-05-18-112109_png", "Screenshot-2022-05-18-134802_png", "abs-sensor-lights-orange-car-260nw-1576423795_jpg", "alert-signal-on-dashboard-car-600w-1405346066_jpg", "brake-light-signal-icon-on-260nw-438286744_jpg", "car-dashboard-260nw-721861657_jpg", "car-dashboard-automobile-control-hand-600w-449045539_jpg", "dc_odometer_mileage_4UWFIK9EME3K4500_jpg", "dc_odometer_mileage_JSFZ6UTIJQERRG3W_jpg", "dc_odometer_mileage_MFAWRFPZ39VPJZJC_jpg", "dc_odometer_mileage_W1KYUSLY8NSMNCJO_jpg", "dc_odometer_mileage_Z982R2LX39UEALOM_jpg", "file190_jpg", "file195_jpg", "file244_jpg", "istockphoto-526262635-612x612_jpg"]
TEST_BASES = ["3d-render-extreme-closeup-illuminated-260nw-526328755_jpg", "3d-render-extreme-closeup-illuminated-260nw-526328827_jpg", "3d-render-extreme-closeup-illuminated-260nw-526328938_jpg", "3d-render-extreme-closeup-illuminated-260nw-526328962_jpg", "3d-render-extreme-closeup-illuminated-260nw-526330864_jpg", "934_jpg", "Screenshot-2022-05-18-102415_png", "Screenshot-2022-05-18-103810_png", "Screenshot-2022-05-18-105312_png", "Screenshot-2022-05-18-142620_png", "Screenshot-2022-05-18-142652_png", "Screenshot-2022-05-18-142937_png", "abs-light-car-dashboard-closeup-260nw-440293648_jpg", "abs-sensor-lights-orange-car-260nw-1572512293_jpg", "abstract-image-car-dashboard-speedometer-260nw-1169773075_jpg", "accumulator-discharged-car-600w-430516348_jpg", "active-safety-crash-warning-modern-600w-1756788386_jpg", "air-bag-vehicle-door-open-600w-2127758855_jpg", "alarm-show-engine-abnormal-600w-100187858_jpg", "alert-car-signs-icons-light-260nw-1295588488_jpg", "automobile-meter-on-night-time-260nw-663056899_jpg", "car-dashboard-airbag-error-warning-260nw-1948457068_jpg", "dc_odometer_mileage_166FZU2HZTXS1TH7_jpg", "dc_odometer_mileage_1UAI21Q2GLYQEW76_jpg", "dc_odometer_mileage_DJ164F1WZLM5XKHD_jpg", "file230_jpg", "file237_jpg", "file283_jpg", "file628_jpg", "istockphoto-178905614-612x612_jpg", "stock-photo-car-dashboard-light-symbols-background-1689839530_jpg"]
LEGACY_BASES = ["3d-render-extreme-closeup-illuminated-260nw-526328827_jpg", "3d-render-extreme-closeup-illuminated-260nw-526330864_jpg", "934_jpg", "Screenshot-2022-05-18-103810_png", "Screenshot-2022-05-18-142652_png", "abs-light-car-dashboard-closeup-260nw-440293648_jpg", "abs-sensor-lights-orange-car-260nw-1572512293_jpg", "accumulator-discharged-car-600w-430516348_jpg", "alarm-show-engine-abnormal-600w-100187858_jpg", "car-dashboard-airbag-error-warning-260nw-1948457068_jpg", "dc_odometer_mileage_1UAI21Q2GLYQEW76_jpg", "dc_odometer_mileage_DJ164F1WZLM5XKHD_jpg", "file628_jpg"]
FIXES = json.loads(r'''{"76c8_jpg.rf.5cf0401532ccaf51dd880ffae719bd5e": "2 0.4453125 0.49375 0.03671875 0.04609375\n9 0.4859375 0.41796875 0.03359375 0.05546875\n6 0.5859375 0.49453125 0.03671875 0.03359375\n5 0.5875 0.596875 0.034375 0.059375\n0 0.5140625 0.784375 0.04296875 0.0609375\n3 0.425 0.87421875 0.03671875 0.04609375\n7 0.4546875 0.953125 0.028125 0.046875\n", "Screenshot-2022-05-18-102604_png.rf.729c8517d769a70957a702ccdba99ebe": "4 0.35703125 0.5171875 0.01875 0.03515625\n9 0.38671875 0.52421875 0.01953125 0.03359375\n7 0.40703125 0.57421875 0.02109375 0.0359375\n3 0.54140625 0.28515625 0.02109375 0.02734375\n0 0.78671875 0.54296875 0.02265625 0.02890625\n1 0.84375 0.525 0.0203125 0.02890625\n", "Screenshot-2022-05-18-105813_png.rf.451abc7e1c9d76fcac0695c8fe27cc73": "0 0.26953125 0.77734375 0.02890625 0.03984375\n1 0.309375 0.77109375 0.02890625 0.03828125\n3 0.51484375 0.49765625 0.03203125 0.04375\n9 0.934375 0.68125 0.021875 0.028125\n8 0.56015625 0.4359375 0.0375 0.05625\n", "Screenshot-2022-05-18-110004_png.rf.7c2a4ded787b772707a0af574c92e465": "3 0.621875 0.409375 0.015625 0.02109375\n1 0.5484375 0.36796875 0.02265625 0.01328125\n7 0.1953125 0.36953125 0.01875 0.0296875\n5 0.5703125 0.4984375 0.0171875 0.025\n0 0.20234375 0.321875 0.02109375 0.02734375\n9 0.27890625 0.371875 0.01640625 0.02578125\n", "bangkok-thailand-13022018-nissan-juke-600w-1045654000_jpg.rf.520b91ac6b845e48a88608f053230039": "1 0.7890625 0.85703125 0.03828125 0.04765625\n2 0.3 0.70625 0.03359375 0.03125\n3 0.2984375 0.7546875 0.03671875 0.04296875\n6 0.25546875 0.76640625 0.03515625 0.0234375\n", "dc_odometer_mileage_Z982R2LX39UEALOM_jpg.rf.69bbcb5a2f3de983dda9c9a221284e56": "3 0.12109375 0.63125 0.0296875 0.02265625\n1 0.28828125 0.703125 0.0390625 0.03828125\n6 0.3359375 0.70078125 0.03515625 0.01953125\n", "Screenshot-2022-05-18-102415_png.rf.d88010c7903d9ba6a69a9acadf659d77": "2 0.0828125 0.18046875 0.028125 0.0453125\n5 0.3546875 0.16796875 0.0328125 0.06015625\n6 0.35 0.25390625 0.03984375 0.040625\n3 0.65625 0.40703125 0.04921875 0.0671875\n0 0.73046875 0.25625 0.05 0.06640625\n1 0.79296875 0.26875 0.0515625 0.06953125\n9 0.8375 0.34609375 0.04609375 0.06875\n", "file230_jpg.rf.97baacb5b8169519bfb8b882b37dfe33": "1 0.64453125 0.67734375 0.04453125 0.05546875\n6 0.040859 0.234922 0.048906 0.033594\n", "stock-photo-car-dashboard-light-symbols-background-1689839530_jpg.rf.70f0405ccf73525929e1b420c3b77c4e": "7 0.65 0.45703125 0.04140625 0.0515625\n4 0.5734375 0.3765625 0.03671875 0.059375\n0 0.53671875 0.209375 0.04921875 0.05\n3 0.669141 0.289219 0.057031 0.057500\n"}''')
NEG_BASES = json.loads(r'''["Door_open-109-_jpg", "Door_open-110-_jpg", "Door_open-118-_jpg", "Door_open-119-_jpg", "Door_open-130-_jpg", "Door_open-132-_jpg", "Door_open-133-_jpg", "Door_open-134-_jpg", "Door_open-137-_jpg", "Door_open-146-_jpg", "Door_open-151-_jpg", "Door_open-153-_jpg", "Door_open-156-_jpg", "Door_open-160-_jpg", "Door_open-162-_jpg", "Door_open-17-_jpg", "Door_open-174-_jpg", "Door_open-176-_jpg", "Door_open-178-_jpg", "Door_open-18-_jpg", "Door_open-180-_jpg", "Door_open-188-_jpg", "Door_open-189-_jpg", "Door_open-196-_jpg", "Door_open-197-_jpg", "Door_open-205-_jpg", "Door_open-206-_jpg", "Door_open-217-_jpg", "Door_open-220-_jpg", "Door_open-223-_jpg", "Door_open-227-_jpg", "Door_open-229-_jpg", "Door_open-230-_jpg", "Door_open-248-_jpg", "Door_open-25-_jpg", "Door_open-26-_jpg", "Door_open-265-_jpg", "Door_open-275-_jpg", "Door_open-276-_jpg", "Door_open-283-_jpg", "Door_open-284-_jpg", "Door_open-292-_jpg", "Door_open-293-_jpg", "Door_open-304-_jpg", "Door_open-307-_jpg", "Door_open-309-_jpg", "Door_open-31-_jpg", "Door_open-310-_jpg", "Door_open-312-_jpg", "Door_open-313-_jpg", "Door_open-315-_jpg", "Door_open-316-_jpg", "Door_open-317-_jpg", "Door_open-326-_jpg", "Door_open-35-_jpg", "Door_open-36-_jpg", "Door_open-397-_jpg", "Door_open-4-_jpg", "Door_open-407-_jpg", "Door_open-408-_jpg", "Door_open-416-_jpg", "Door_open-418-_jpg", "Door_open-431-_jpg", "Door_open-432-_jpg", "Door_open-438-_jpg", "Door_open-442-_jpg", "Door_open-443-_jpg", "Door_open-445-_jpg", "Door_open-449-_jpg", "Door_open-451-_jpg", "Door_open-457-_jpg", "Door_open-459-_jpg", "Door_open-460-_jpg", "Door_open-47-_jpg", "Door_open-474-_jpg", "Door_open-48-_jpg", "Door_open-481-_jpg", "Door_open-49-_jpg", "Door_open-493-_jpg", "Door_open-496-_jpg", "Door_open-497-_jpg", "Door_open-499-_jpg", "Door_open-504-_jpg", "Door_open-51-_jpg", "Door_open-512-_jpg", "Door_open-522-_jpg", "Door_open-523-_jpg", "Door_open-528-_jpg", "Door_open-530-_jpg", "Door_open-56-_jpg", "Door_open-59-_jpg", "Door_open-64-_jpg", "Door_open-69-_jpg", "Door_open-73-_jpg", "Door_open-8-_jpg", "Door_open-82-_jpg", "Door_open-85-_jpg", "Door_open-87-_jpg", "Door_open-93-_jpg", "Door_open-97-_jpg", "Fog-Lamp-Indicator-Light-1_7_11zon_jpeg", "Fog-Lamp-Indicator-Light-2_8_11zon_jpeg", "Fog-lamp1_jpg", "Fog-lamp2_jpg", "Fog-lamp3_jpg", "Fog-lamp4_jpg", "Lane-Departure-Warning-Light-1_9_11zon_jpeg", "Lane-Departure-Warning-Light-2_10_11zon_jpeg", "Lane-departure-1-_jpg", "Lane-departure-10-_jpg", "Lane-departure-103-_jpg", "Lane-departure-106-_jpg", "Lane-departure-108-_jpg", "Lane-departure-11-_jpg", "Lane-departure-113-_jpg", "Lane-departure-12-_jpg", "Lane-departure-120-_jpg", "Lane-departure-123-_jpg", "Lane-departure-127-_jpg", "Lane-departure-134-_jpg", "Lane-departure-135-_jpg", "Lane-departure-137-_jpg", "Lane-departure-138-_jpg", "Lane-departure-155-_jpg", "Lane-departure-156-_jpg", "Lane-departure-157-_jpg", "Lane-departure-159-_jpg", "Lane-departure-161-_jpg", "Lane-departure-162-_jpg", "Lane-departure-164-_jpg", "Lane-departure-165-_jpg", "Lane-departure-178-_jpg", "Lane-departure-179-_jpg", "Lane-departure-187-_jpg", "Lane-departure-194-_jpg", "Lane-departure-195-_jpg", "Lane-departure-197-_jpg", "Lane-departure-198-_jpg", "Lane-departure-1_jpg", "Lane-departure-2-_jpg", "Lane-departure-214-_jpg", "Lane-departure-216-_jpg", "Lane-departure-223-_jpg", "Lane-departure-225-_jpg", "Lane-departure-227-_jpg", "Lane-departure-229-_jpg", "Lane-departure-23-_jpg", "Lane-departure-231-_jpg", "Lane-departure-233-_jpg", "Lane-departure-237-_jpg", "Lane-departure-240-_jpg", "Lane-departure-241-_jpg", "Lane-departure-243-_jpg", "Lane-departure-25-_jpg", "Lane-departure-260-_jpg", "Lane-departure-262-_jpg", "Lane-departure-263-_jpg", "Lane-departure-265-_jpg", "Lane-departure-266-_jpg", "Lane-departure-268-_jpg", "Lane-departure-269-_jpg", "Lane-departure-27-_jpg", "Lane-departure-270-_jpg", "Lane-departure-273-_jpg", "Lane-departure-274-_jpg", "Lane-departure-288-_jpg", "Lane-departure-29-_jpg", "Lane-departure-290-_jpg", "Lane-departure-2_jpg", "Lane-departure-3-_jpg", "Lane-departure-30-_jpg", "Lane-departure-312-_jpg", "Lane-departure-35-_jpg", "Lane-departure-36-_jpg", "Lane-departure-375-_jpg", "Lane-departure-376-_jpg", "Lane-departure-377-_jpg", "Lane-departure-379-_jpg", "Lane-departure-384-_jpg", "Lane-departure-385-_jpg", "Lane-departure-399-_jpg", "Lane-departure-3_jpg", "Lane-departure-40-_jpg", "Lane-departure-400-_jpg", "Lane-departure-402-_jpg", "Lane-departure-41-_jpg", "Lane-departure-417-_jpg", "Lane-departure-418-_jpg", "Lane-departure-42-_jpg", "Lane-departure-43-_jpg", "Lane-departure-44-_jpg", "Lane-departure-45-_jpg", "Lane-departure-4_jpg", "Lane-departure-5-_jpg", "Lane-departure-60-_jpg", "Lane-departure-63-_jpg", "Lane-departure-65-_jpg", "Lane-departure-7-_jpg", "Lane-departure-70-_jpg", "Lane-departure-8-_jpg", "Lane-departure-82-_jpg", "Lane-departure-86-_jpg", "Lane-departure-88-_jpg", "Lane-departure-9-_jpg", "Lane-departure-97-_jpg", "Lane-departure-99-_jpg", "Low-Fuel-11-_jpg", "Low-Fuel-111-_jpg", "Low-Fuel-119-_jpg", "Low-Fuel-15-_jpg", "Low-Fuel-18-_jpg", "Low-Fuel-204-_jpg", "Low-Fuel-206-_jpg", "Low-Fuel-239-_jpg", "Low-Fuel-240-_jpg", "Low-Fuel-247-_jpg", "Low-Fuel-250-_jpg", "Low-Fuel-271-_jpg", "Low-Fuel-274-_jpg", "Low-Fuel-293-_jpg", "Low-Fuel-33-_jpg", "Low-Fuel-343-_jpg", "Low-Fuel-372-_jpg", "Low-Fuel-373-_jpg", "Low-Fuel-379-_jpg", "Low-Fuel-381-_jpg", "Low-Fuel-384-_jpg", "Low-Fuel-389-_jpg", "Low-Fuel-414-_jpg", "Low-Fuel-430-_jpg", "Low-Fuel-48-_jpg", "Low-Fuel-49-_jpg", "Low-Fuel-5-_jpg", "Low-Fuel-8-_jpg", "Low-Fuel-93-_jpg", "Low-Fuel-Indicator-Light-1_11_11zon_jpeg", "Low-Fuel-Indicator-Light-2_12_11zon_jpeg", "Low-fuel1_jpg", "Low-fuel2_jpg", "Low-fuel3_jpg", "Low-fuel4_jpg", "Seat-Belt-1_jpg", "Seat-Belt-2_jpg", "Seat-Belt-3_jpg", "Seat-Belt-4_jpg", "Seat-Belt-Reminder-Light-1_jpeg", "Seat-Belt-Reminder-Light-2_jpeg", "Seat-belt-11-_jpg", "Seat-belt-12-_jpg", "Seat-belt-125-_jpg", "Seat-belt-132-_jpg", "Seat-belt-15-_jpg", "Seat-belt-16-_jpg", "Seat-belt-17-_jpg", "Seat-belt-18-_jpg", "Seat-belt-19-_jpg", "Seat-belt-20-_jpg", "Seat-belt-21-_jpg", "Seat-belt-22-_jpg", "Seat-belt-23-_jpg", "Seat-belt-24-_jpg", "Seat-belt-25-_jpg", "Seat-belt-3-_jpg", "Seat-belt-36-_jpg", "Seat-belt-39-_jpg", "Seat-belt-4-_jpg", "Seat-belt-45-_jpg", "Seat-belt-46-_jpg", "Seat-belt-5-_jpg", "Seat-belt-51-_jpg", "Seat-belt-56-_jpg", "Seat-belt-58-_jpg", "Seat-belt-65-_jpg", "Seat-belt-69-_jpg", "Seat-belt-70-_jpg", "Seat-belt-74-_jpg", "Seat-belt-76-_jpg", "Seat-belt-77-_jpg", "Seat-belt-78-_jpg", "Seat-belt-84-_jpg", "Seat-belt-87-_jpg", "Seat-belt-90-_jpg", "Seat-belt-93-_jpg", "Washer-Fluid-Indicator-Light-1_jpeg", "Washer-Fluid-Indicator-Light-2_jpeg", "Washer-fluid-100-_jpg", "Washer-fluid-101-_jpg", "Washer-fluid-102-_jpg", "Washer-fluid-104-_jpg", "Washer-fluid-109-_jpg", "Washer-fluid-110-_jpg", "Washer-fluid-113-_jpg", "Washer-fluid-115-_jpg", "Washer-fluid-121-_jpg", "Washer-fluid-122-_jpg", "Washer-fluid-124-_jpg", "Washer-fluid-134-_jpg", "Washer-fluid-155-_jpg", "Washer-fluid-157-_jpg", "Washer-fluid-158-_jpg", "Washer-fluid-159-_jpg", "Washer-fluid-162-_jpg", "Washer-fluid-163-_jpg", "Washer-fluid-164-_jpg", "Washer-fluid-166-_jpg", "Washer-fluid-170-_jpg", "Washer-fluid-172-_jpg", "Washer-fluid-175-_jpg", "Washer-fluid-176-_jpg", "Washer-fluid-178-_jpg", "Washer-fluid-183-_jpg", "Washer-fluid-184-_jpg", "Washer-fluid-186-_jpg", "Washer-fluid-187-_jpg", "Washer-fluid-188-_jpg", "Washer-fluid-189-_jpg", "Washer-fluid-196-_jpg", "Washer-fluid-197-_jpg", "Washer-fluid-200-_jpg", "Washer-fluid-209-_jpg", "Washer-fluid-218-_jpg", "Washer-fluid-220-_jpg", "Washer-fluid-224-_jpg", "Washer-fluid-227-_jpg", "Washer-fluid-229-_jpg", "Washer-fluid-231-_jpg", "Washer-fluid-232-_jpg", "Washer-fluid-236-_jpg", "Washer-fluid-238-_jpg", "Washer-fluid-240-_jpg", "Washer-fluid-241-_jpg", "Washer-fluid-243-_jpg", "Washer-fluid-249-_jpg", "Washer-fluid-250-_jpg", "Washer-fluid-252-_jpg", "Washer-fluid-259-_jpg", "Washer-fluid-261-_jpg", "Washer-fluid-263-_jpg", "Washer-fluid-269-_jpg", "Washer-fluid-270-_jpg", "Washer-fluid-274-_jpg", "Washer-fluid-288-_jpg", "Washer-fluid-290-_jpg", "Washer-fluid-291-_jpg", "Washer-fluid-293-_jpg", "Washer-fluid-294-_jpg", "Washer-fluid-296-_jpg", "Washer-fluid-301-_jpg", "Washer-fluid-302-_jpg", "Washer-fluid-305-_jpg", "Washer-fluid-306-_jpg", "Washer-fluid-308-_jpg", "Washer-fluid-312-_jpg", "Washer-fluid-315-_jpg", "Washer-fluid-316-_jpg", "Washer-fluid-324-_jpg", "Washer-fluid-326-_jpg", "Washer-fluid-328-_jpg", "Washer-fluid-329-_jpg", "Washer-fluid-334-_jpg", "Washer-fluid-363-_jpg", "Washer-fluid-371-_jpg", "Washer-fluid-381-_jpg", "Washer-fluid-3_jpeg", "Washer-fluid-3_jpg", "Washer-fluid-404-_jpg", "Washer-fluid-411-_jpg", "Washer-fluid-416-_jpg", "Washer-fluid-417-_jpg", "Washer-fluid-425-_jpg", "Washer-fluid-435-_jpg", "Washer-fluid-436-_jpg", "Washer-fluid-444-_jpg", "Washer-fluid-445-_jpg", "Washer-fluid-469-_jpg", "Washer-fluid-97-_jpg", "Washer-fluid10_jpeg", "Washer-fluid15_jpeg", "Washer-fluid17_jpeg", "Washer-fluid4_jpg", "Washer-fluid6_jpg", "Washer-fluid8_jpeg", "Washer-fluid8_jpg", "electronic-power-101-_jpg", "electronic-power-118-_jpg", "electronic-power-120-_jpg", "electronic-power-132-_jpg", "electronic-power-134-_jpg", "electronic-power-135-_jpg", "electronic-power-136-_jpg", "electronic-power-144-_jpg", "electronic-power-146-_jpg", "electronic-power-160-_jpg", "electronic-power-187-_jpg", "electronic-power-188-_jpg", "electronic-power-198-_jpg", "electronic-power-2-_jpg", "electronic-power-217-_jpg", "electronic-power-218-_jpg", "electronic-power-220-_jpg", "electronic-power-228-_jpg", "electronic-power-236-_jpg", "electronic-power-237-_jpg", "electronic-power-248-_jpg", "electronic-power-25-_jpg", "electronic-power-26-_jpg", "electronic-power-268-_jpg", "electronic-power-269-_jpg", "electronic-power-27-_jpg", "electronic-power-270-_jpg", "electronic-power-282-_jpg", "electronic-power-283-_jpg", "electronic-power-293-_jpg", "electronic-power-294-_jpg", "electronic-power-311-_jpg", "electronic-power-313-_jpg", "electronic-power-314-_jpg", "electronic-power-316-_jpg", "electronic-power-323-_jpg", "electronic-power-324-_jpg", "electronic-power-333-_jpg", "electronic-power-334-_jpg", "electronic-power-365-_jpg", "electronic-power-366-_jpg", "electronic-power-368-_jpg", "electronic-power-370-_jpg", "electronic-power-382-_jpg", "electronic-power-410-_jpg", "electronic-power-412-_jpg", "electronic-power-413-_jpg", "electronic-power-415-_jpg", "electronic-power-43-_jpg", "electronic-power-431-_jpg", "electronic-power-433-_jpg", "electronic-power-44-_jpg", "electronic-power-45-_jpg", "electronic-power-464-_jpg", "electronic-power-47-_jpg", "electronic-power-48-_jpg", "electronic-power-543-_jpg", "electronic-power-55-_jpg", "electronic-power-56-_jpg", "electronic-power-57-_jpg", "electronic-power-642-_jpg", "electronic-power-644-_jpg", "electronic-power-660-_jpg", "electronic-power-661-_jpg", "electronic-power-663-_jpg", "electronic-power-665-_jpg", "electronic-power-674-_jpg", "electronic-power-683-_jpg", "electronic-power-693-_jpg", "electronic-power-694-_jpg", "electronic-power-714-_jpg", "electronic-power-716-_jpg", "electronic-power-76-_jpg", "electronic-power-77-_jpg", "electronic-power-96-_jpg"]''')
print(len(VAL_BASES), "val |", len(TEST_BASES), "test |", len(FIXES), "corrected label files |", len(NEG_BASES), "negatives")


# ## 3. Build the dataset
# 
# Expected: `val 18`, `test 31`, `real training photos 85`, `icon sheets 500`. The cell stops if the counts differ.
# 
# Extra zips are matched to the 10 classes by keywords in their class names; the mapping is printed so you can check it. Images whose file name matches a validation or test photo are skipped.

# In[6]:


OUR = ['Anti Lock Braking System', 'Braking System Issue', 'Charging System Issue', 'Check Engine',
       'Electronic Stability Problem -ESP-', 'Engine Overheating Warning Light', 'Low Engine Oil Warning Light',
       'Low Tire Pressure Warning Light', 'Master warning light', 'SRS-Airbag']
SHORT = ["ABS", "Brake", "Charge", "CheckEng", "ESP", "Overheat", "Oil", "Tire", "Master", "Airbag"]
SYN = re.compile(r"_rot_\d+_\d+px", re.I)
IMG_EXT = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}
OUT = ROOT / "ds"


def base(name):
    return name.split(".rf.")[0]


def images_of(root):
    out = []
    for split in ("train", "valid", "val", "test"):
        d = Path(root) / split / "images"
        if d.exists():
            out += sorted(p for p in d.glob("*") if p.suffix.lower() in IMG_EXT)
    return out


def label_rows(img):
    f = img.parent.parent / "labels" / (img.stem + ".txt")
    return [l.split() for l in f.read_text().splitlines() if l.strip()] if f.exists() else []


def write(img, split, lines, stem=None):
    stem = stem or img.stem
    (OUT / split / "images").mkdir(parents=True, exist_ok=True)
    (OUT / split / "labels").mkdir(parents=True, exist_ok=True)
    shutil.copy2(img, OUT / split / "images" / (stem + img.suffix))
    (OUT / split / "labels" / (stem + ".txt")).write_text("".join(l + "\n" for l in lines))


if OUT.exists():
    shutil.rmtree(OUT)

src_names = yaml.safe_load(open(SRC / "data.yaml"))["names"]
MAP = {i: OUR.index(n) for i, n in enumerate(src_names) if n in OUR}
assert len(MAP) == 10, "the 10 classes were not all found in the zip"

val_b, test_b, neg_b = set(VAL_BASES), set(TEST_BASES), set(NEG_BASES)
all_imgs = images_of(SRC)
all_bases = {base(p.name) for p in all_imgs}
missing = (val_b | test_b) - all_bases
assert not missing, f"{len(missing)} validation/test photos are missing from the zip"

# the original Car Dashboard Icons photos are exactly the images whose labels use only the 10 classes
real_train, sheets, negatives, seen = [], [], [], set()
for p in all_imgs:
    b = base(p.name)
    if b in seen:
        continue
    rows = label_rows(p)
    if b in neg_b:
        seen.add(b)
        negatives.append(p)
        continue
    if not rows or not all(int(r[0]) in MAP for r in rows):
        continue
    seen.add(b)
    lines = FIXES[p.stem].splitlines() if p.stem in FIXES else [f"{MAP[int(r[0])]} {' '.join(r[1:5])}" for r in rows]
    if b in val_b:
        write(p, "val", lines)
    elif b in test_b:
        write(p, "test", lines)
    elif SYN.search(b):
        sheets.append((p, lines))
    else:
        real_train.append((p, lines))

random.Random(SEED).shuffle(sheets)
for p, lines in real_train:
    for k in range(REAL_COPIES):
        write(p, "train", lines, f"{p.stem}__r{k}")
for p, lines in sheets[:N_SHEETS]:
    write(p, "train", lines)
for p in negatives:
    write(p, "train", [], f"neg__{p.stem}")

n_val = len(list((OUT / "val" / "images").glob("*")))
n_test = len(list((OUT / "test" / "images").glob("*")))
print(f"val {n_val} | test {n_test} | real training photos {len(real_train)} | icon sheets {len(sheets)} | negatives {len(negatives)}")
assert (n_val, n_test, len(real_train), len(sheets)) == (18, 31, 85, 500), "unexpected dataset contents"


# In[7]:


KEYWORDS = [("anti lock", 0), ("anti-lock", 0), ("abs", 0), ("charging", 2), ("charge system", 2), ("check engine", 3),
            ("stability", 4), ("esp", 4), ("overheat", 5), ("coolant", 5), ("engine temp", 5), ("oil", 6),
            ("tire", 7), ("tyre", 7), ("master", 8), ("airbag", 9), ("air bag", 9), ("srs", 9),
            ("braking system", 1), ("brake system", 1), ("brake trouble", 1)]


def map_class(name):
    n = name.lower()
    if n in [o.lower() for o in OUR]:
        return [o.lower() for o in OUR].index(n)
    if "off" in n.split() or "traction" in n or "pad" in n:
        return None
    for key, idx in KEYWORDS:
        if re.search(r"\b" + re.escape(key), n):
            return idx
    return None


n_extra = 0
for zi, zp in enumerate(EXTRA_ZIPS):
    ex = ROOT / f"extra{zi}"
    zipfile.ZipFile(zp).extractall(ex)
    ycands = sorted(ex.rglob("data.yaml"))
    assert ycands, f"no data.yaml in {zp}"
    ex = ycands[0].parent
    names = yaml.safe_load(open(ycands[0]))["names"]
    names = [names[k] for k in sorted(names)] if isinstance(names, dict) else names
    emap = {i: map_class(str(n)) for i, n in enumerate(names)}
    print(f"\n{Path(zp).name}: class mapping")
    for i, n in enumerate(names):
        print(f"  {n!r:55} -> {SHORT[emap[i]] if emap[i] is not None else 'ignored'}")
    kept = skipped = 0
    for p in images_of(ex):
        b = base(p.name)
        rows = label_rows(p)
        lines = [f"{emap[int(r[0])]} {' '.join(r[1:5])}" for r in rows if emap.get(int(r[0])) is not None]
        if b in val_b or b in test_b or b in seen or not lines:
            skipped += 1
            continue
        seen.add(b)
        write(p, "train", lines, f"extra{zi}__{p.stem}")
        kept += 1
    n_extra += kept
    print(f"  added {kept} images, skipped {skipped} (no usable labels, duplicates, or validation/test photos)")

DATA = ROOT / "data.yaml"
yaml.safe_dump({"path": str(OUT), "train": "train/images", "val": "val/images", "test": "test/images", "names": OUR},
               open(DATA, "w"), sort_keys=False)
n_train = len(list((OUT / "train" / "images").glob("*")))
print(f"\ntraining images: {n_train}  (real {len(real_train)} x{REAL_COPIES}, sheets {min(N_SHEETS, len(sheets))}, "
      f"negatives {len(negatives)}, extra {n_extra})")


# ## 4. Train
# 
# About 40 s per epoch on a T4 without extra zips: roughly 20 minutes from `best.pt`, 30 minutes from COCO weights. If Colab runs out of memory, set `BATCH = 4` in section 1.

# In[8]:


from ultralytics import YOLO

PROJECT = str(ROOT / "runs")
NAME = "r4_y11s_960"

model = YOLO(WARM or "yolo11s.pt")
extra_args = dict(optimizer="AdamW", lr0=0.0004, warmup_epochs=1.0) if WARM else {}
model.train(
    data=str(DATA),
    imgsz=IMGSZ,
    epochs=EPOCHS,
    patience=PATIENCE,
    batch=BATCH,
    seed=SEED,
    fraction=FRACTION,
    cos_lr=True,
    fliplr=0.0,
    scale=0.5,
    degrees=10.0,
    shear=4.0,
    mosaic=1.0,
    close_mosaic=8,
    project=PROJECT,
    name=NAME,
    exist_ok=True,
    **extra_args,
)
BEST = str(Path(model.trainer.save_dir) / "weights" / "best.pt")
print(BEST)


# ## 5. Evaluate against round 2
# 
# "R2" is the round-2 model scored on exactly these clean, corrected images. Macro precision and recall are the numbers to compare with the 80% target.

# In[9]:


import pandas as pd
from IPython.display import display
from PIL import Image as PILImage

best = YOLO(BEST)
legacy_b = set(LEGACY_BASES)
legacy_files = [p for p in sorted((OUT / "test" / "images").glob("*")) if base(p.name) in legacy_b]
legacy_list = ROOT / "legacy13.txt"
legacy_list.write_text("\n".join(str(p) for p in legacy_files) + "\n")
LEGACY = ROOT / "legacy13.yaml"
yaml.safe_dump({"path": str(OUT), "train": str(legacy_list), "val": str(legacy_list), "names": OUR}, open(LEGACY, "w"), sort_keys=False)

ROUND2 = {"val (18 images)": [0.739, 0.762, 0.84], "test (31 images)": [0.696, 0.675, 0.774], "original 13 test images": [0.684, 0.825, 0.843]}
per_class = {}


def ev(tag, data, split):
    r = best.val(data=str(data), split=split, imgsz=IMGSZ, batch=8, verbose=False, plots=False,
                 project=PROJECT, name=f"{NAME}_eval", exist_ok=True)
    per_class[tag] = pd.DataFrame({"class": [SHORT[int(i)] for i in r.box.ap_class_index],
                                   "precision": r.box.p, "recall": r.box.r, "AP50": r.box.ap50}).round(3)
    return float(r.box.mp), float(r.box.mr), float(r.box.map50)


res = {"val (18 images)": ev("val", DATA, "val"), "test (31 images)": ev("test", DATA, "test"),
       "original 13 test images": ev("legacy", LEGACY, "val")}
rows = []
for k, (p, r, m) in res.items():
    p2, r2, m2 = ROUND2[k]
    rows.append({"set": k, "precision R2": p2, "precision R4": round(p, 3), "recall R2": r2, "recall R4": round(r, 3),
                 "mAP50 R2": m2, "mAP50 R4": round(m, 3)})
summary = pd.DataFrame(rows)
display(summary)
print("\nPer class, test:")
display(per_class["test"])


# ### Where the remaining errors are
# 
# Counts every labelled object in validation + test at confidence 0.25.

# In[10]:


from collections import Counter


def iou(a, b):
    x1, y1, x2, y2 = max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3])
    inter = max(0, x2 - x1) * max(0, y2 - y1)
    return inter / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter + 1e-9)


objs, n_extra_boxes = [], 0
for split in ("val", "test"):
    for ip in sorted((OUT / split / "images").glob("*")):
        W, H = PILImage.open(ip).size
        gt = []
        for line in (OUT / split / "labels" / (ip.stem + ".txt")).read_text().splitlines():
            if line.strip():
                c, x, y, w, h = line.split()[:5]
                x, y, w, h = float(x) * W, float(y) * H, float(w) * W, float(h) * H
                gt.append((int(c), [x - w / 2, y - h / 2, x + w / 2, y + h / 2]))
        r = best.predict(str(ip), imgsz=IMGSZ, conf=0.25, verbose=False)[0]
        pr = [(int(c), b.tolist()) for c, b in zip(r.boxes.cls, r.boxes.xyxy)]
        used, status = set(), [None] * len(gt)
        for same_class in (True, False):                  # correct-class matches first, then wrong-class
            for i, (gc, gb) in enumerate(gt):
                if status[i]:
                    continue
                cand = [(iou(gb, pb), j) for j, (pc, pb) in enumerate(pr)
                        if j not in used and (pc == gc) == same_class and iou(gb, pb) >= 0.5]
                if cand:
                    used.add(max(cand)[1])
                    status[i] = "correct" if same_class else "wrong class"
        for (gc, gb), st in zip(gt, status):
            objs.append({"cls": SHORT[gc], "status": st or "missed", "side": ((gb[2] - gb[0]) * (gb[3] - gb[1])) ** 0.5})
        n_extra_boxes += len(pr) - len(used)

df = pd.DataFrame(objs)
n = len(df)
c = Counter(df["status"])
print(f"{n} objects: correct {c['correct'] / n:.0%}, wrong class {c['wrong class'] / n:.0%}, "
      f"missed {c['missed'] / n:.0%}; extra boxes {n_extra_boxes}")
print("round 2 on the same images: 145 objects: correct 76%, wrong class 6%, missed 19%; extra boxes 36; boxes under 24 px 64% correct (n=75), 24-48 px 93% (n=54)")
df["size"] = pd.cut(df["side"], [0, 24, 48, 96, 10000], labels=["<24 px", "24-48 px", "48-96 px", ">96 px"])
display(pd.crosstab(df["size"], df["status"], normalize="index").round(2).assign(n=df["size"].value_counts()))
display(pd.crosstab(df["cls"], df["status"]))


# In[11]:


from google.colab import files
files.download(BEST)

