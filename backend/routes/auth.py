from datetime import datetime, timedelta
from typing import Optional
import bcrypt
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError, jwt
from pydantic import BaseModel, EmailStr
from supabase import Client

from database import get_db
from backend_config import settings

router = APIRouter(prefix="/auth", tags=["Authentication"])

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="api/auth/login")

# Pydantic Schemas
class DriverRegister(BaseModel):
    email: EmailStr
    password: str
    full_name: str

class DriverLogin(BaseModel):
    email: EmailStr
    password: str

class Token(BaseModel):
    access_token: str
    token_type: str
    driver_id: str
    full_name: str

class DriverResponse(BaseModel):
    id: str
    email: str
    full_name: str
    created_at: str


# Password helpers
def verify_password(plain_password: str, hashed_password: str) -> bool:
    try:
        return bcrypt.checkpw(
            plain_password.encode("utf-8"),
            hashed_password.encode("utf-8")
        )
    except Exception:
        return False

def get_password_hash(password: str) -> str:
    pwd_bytes = password.encode("utf-8")
    salt = bcrypt.gensalt()
    hashed = bcrypt.hashpw(pwd_bytes, salt)
    return hashed.decode("utf-8")

def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    to_encode = data.copy()
    if expires_delta:
        expire = datetime.utcnow() + expires_delta
    else:
        expire = datetime.utcnow() + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    to_encode.update({"exp": expire})
    encoded_jwt = jwt.encode(to_encode, settings.JWT_SECRET_KEY, algorithm="HS256")
    return encoded_jwt


# Authentication Dependency
def get_current_driver(token: str = Depends(oauth2_scheme), db: Client = Depends(get_db)) -> dict:
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = jwt.decode(token, settings.JWT_SECRET_KEY, algorithms=["HS256"])
        driver_id: str = payload.get("sub")
        if driver_id is None:
            raise credentials_exception
    except JWTError:
        raise credentials_exception

    # Query driver in Supabase
    try:
        response = db.table("drivers").select("id, email, full_name, created_at").eq("id", driver_id).execute()
        if not response.data or len(response.data) == 0:
            raise credentials_exception
        return response.data[0]
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database lookup failed: {str(e)}"
        )


# API Endpoints
@router.post("/register", response_model=DriverResponse, status_code=status.HTTP_201_CREATED)
def register(driver_data: DriverRegister, db: Client = Depends(get_db)):
    # 1. Check if email already exists
    try:
        existing = db.table("drivers").select("id").eq("email", driver_data.email).execute()
        if existing.data and len(existing.data) > 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Email is already registered"
            )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database query failed: {str(e)}"
        )

    # 2. Hash password and insert
    hashed_pwd = get_password_hash(driver_data.password)
    new_driver = {
        "email": driver_data.email,
        "password_hash": hashed_pwd,
        "full_name": driver_data.full_name
    }

    try:
        insert_res = db.table("drivers").insert(new_driver).execute()
        if not insert_res.data or len(insert_res.data) == 0:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Failed to create driver record"
            )
        driver_record = insert_res.data[0]
        return DriverResponse(
            id=driver_record["id"],
            email=driver_record["email"],
            full_name=driver_record["full_name"],
            created_at=driver_record["created_at"]
        )
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Registration failed: {str(e)}"
        )


@router.post("/login", response_model=Token)
def login(login_data: DriverLogin, db: Client = Depends(get_db)):
    # 1. Lookup driver by email
    try:
        res = db.table("drivers").select("*").eq("email", login_data.email).execute()
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database query failed: {str(e)}"
        )

    if not res.data or len(res.data) == 0:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    driver = res.data[0]

    # 2. Verify hashed password
    if not verify_password(login_data.password, driver["password_hash"]):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # 3. Create access token
    access_token = create_access_token(data={"sub": driver["id"], "email": driver["email"]})
    return Token(
        access_token=access_token,
        token_type="bearer",
        driver_id=driver["id"],
        full_name=driver["full_name"]
    )


@router.get("/me", response_model=DriverResponse)
def get_me(current_driver: dict = Depends(get_current_driver)):
    return DriverResponse(
        id=current_driver["id"],
        email=current_driver["email"],
        full_name=current_driver["full_name"],
        created_at=current_driver["created_at"]
    )
