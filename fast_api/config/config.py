import joblib
from pathlib import Path
BASE_DIR = Path(__file__).resolve().parent.parent

MODEL_PATH=BASE_DIR / "models" / "valid_locations.pkl"

try:
    with open(MODEL_PATH,'rb') as f:
        VALID_LOCATIONS=joblib.load(f)
        print("done")
except:
    raise "Location did not load"

