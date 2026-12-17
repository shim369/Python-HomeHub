"""テーブル定義(設計書 6章)。

テーブル名・列名は大文字の英字で30文字以内(6.3)。Python 側の属性名は小文字にしている。
ROOMS・SCENES・SETTINGS の列は docs/db/tables.md に定義がある(Issue #5)。
"""

from datetime import datetime

from sqlalchemy import CHAR, ForeignKey, Identity, MetaData, String
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

from app.db.types import Flag, IdentityKey, JsonText, Number, TZDateTime

# 制約名も大文字・30文字以内にそろえる
NAMING_CONVENTION = {
    "pk": "PK_%(table_name)s",
    "fk": "FK_%(table_name)s_%(referred_table_name)s",
    "uq": "UQ_%(table_name)s_%(column_0_name)s",
    "ck": "CK_%(table_name)s_%(constraint_name)s",
    "ix": "IX_%(table_name)s_%(column_0_name)s",
}


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING_CONVENTION)


class Room(Base):
    """ROOMS 部屋(docs/db/tables.md)。"""

    __tablename__ = "ROOMS"

    room_id: Mapped[str] = mapped_column("ROOM_ID", String(32), primary_key=True)
    name: Mapped[str] = mapped_column("NAME", String(50))
    sort_no: Mapped[int] = mapped_column("SORT_NO", Number(4))

    devices: Mapped[list["Device"]] = relationship(back_populates="room")


class Device(Base):
    """DEVICES 家電と現在の状態(6.2)。"""

    __tablename__ = "DEVICES"

    device_id: Mapped[str] = mapped_column("DEVICE_ID", String(32), primary_key=True)
    room_id: Mapped[str] = mapped_column("ROOM_ID", String(32), ForeignKey("ROOMS.ROOM_ID"))
    name: Mapped[str] = mapped_column("NAME", String(100))
    device_type: Mapped[str] = mapped_column("DEVICE_TYPE", String(16))
    online: Mapped[bool] = mapped_column("ONLINE_FLG", Flag())
    state: Mapped[dict] = mapped_column("STATE_JSON", JsonText())
    sort_no: Mapped[int] = mapped_column("SORT_NO", Number(4))
    updated_at: Mapped[datetime] = mapped_column("UPDATED_AT", TZDateTime())

    room: Mapped[Room] = relationship(back_populates="devices")


class DeviceStateLog(Base):
    """DEVICE_STATE_LOGS 状態変更の履歴(6.2)。"""

    __tablename__ = "DEVICE_STATE_LOGS"
    __table_args__ = {"sqlite_autoincrement": True}

    log_id: Mapped[int] = mapped_column("LOG_ID", IdentityKey, Identity(), primary_key=True)
    device_id: Mapped[str] = mapped_column("DEVICE_ID", String(32), ForeignKey("DEVICES.DEVICE_ID"))
    changed: Mapped[dict] = mapped_column("CHANGED_JSON", JsonText())
    source: Mapped[str] = mapped_column("SOURCE", String(16))
    created_at: Mapped[datetime] = mapped_column("CREATED_AT", TZDateTime())


class Scene(Base):
    """SCENES シーン(docs/db/tables.md)。"""

    __tablename__ = "SCENES"

    scene_id: Mapped[str] = mapped_column("SCENE_ID", String(32), primary_key=True)
    name: Mapped[str] = mapped_column("NAME", String(50))
    sort_no: Mapped[int] = mapped_column("SORT_NO", Number(4))

    actions: Mapped[list["SceneAction"]] = relationship(
        order_by="SceneAction.seq_no", back_populates="scene"
    )


class SceneAction(Base):
    """SCENE_ACTIONS シーンに含まれる家電操作(6.2)。"""

    __tablename__ = "SCENE_ACTIONS"

    scene_id: Mapped[str] = mapped_column(
        "SCENE_ID", String(32), ForeignKey("SCENES.SCENE_ID"), primary_key=True
    )
    seq_no: Mapped[int] = mapped_column("SEQ_NO", Number(3), primary_key=True)
    device_id: Mapped[str] = mapped_column("DEVICE_ID", String(32), ForeignKey("DEVICES.DEVICE_ID"))
    action: Mapped[dict] = mapped_column("ACTION_JSON", JsonText())

    scene: Mapped[Scene] = relationship(back_populates="actions")


class Notification(Base):
    """NOTIFICATIONS 通知(6.2)。"""

    __tablename__ = "NOTIFICATIONS"
    __table_args__ = {"sqlite_autoincrement": True}

    notification_id: Mapped[int] = mapped_column(
        "NOTIFICATION_ID", IdentityKey, Identity(), primary_key=True
    )
    device_id: Mapped[str | None] = mapped_column(
        "DEVICE_ID", String(32), ForeignKey("DEVICES.DEVICE_ID"), nullable=True
    )
    level: Mapped[str] = mapped_column("LEVEL_CD", String(8))
    message: Mapped[str] = mapped_column("MESSAGE", String(200))
    read: Mapped[bool] = mapped_column("READ_FLG", Flag())
    created_at: Mapped[datetime] = mapped_column("CREATED_AT", TZDateTime())


class PairedClient(Base):
    """PAIRED_CLIENTS つないだ端末(6.1・6.2)。local ではスマホ、cloud ではテレビとスマホ。"""

    __tablename__ = "PAIRED_CLIENTS"

    client_id: Mapped[str] = mapped_column("CLIENT_ID", String(36), primary_key=True)
    name: Mapped[str] = mapped_column("NAME", String(50))
    token_hash: Mapped[str] = mapped_column("TOKEN_HASH", CHAR(64), unique=True)
    created_at: Mapped[datetime] = mapped_column("CREATED_AT", TZDateTime())
    last_used_at: Mapped[datetime | None] = mapped_column(
        "LAST_USED_AT", TZDateTime(), nullable=True
    )
    revoked: Mapped[bool] = mapped_column("REVOKED_FLG", Flag())
    # 解除した日時(10.2「解除した端末は30日後に削除」のため。6.2 にない列。Q-UI-05)
    revoked_at: Mapped[datetime | None] = mapped_column("REVOKED_AT", TZDateTime(), nullable=True)
    kind: Mapped[str] = mapped_column("KIND", String(8), server_default="phone")  # tv / phone
    role: Mapped[str] = mapped_column("ROLE_CD", String(8), server_default="member")  # owner も
    # つないでおく期限。解除するまで使えるなら NULL(5.6)
    expires_at: Mapped[datetime | None] = mapped_column("EXPIRES_AT", TZDateTime(), nullable=True)


class Setting(Base):
    """SETTINGS 表示設定(1行のみ。docs/db/tables.md)。"""

    __tablename__ = "SETTINGS"

    setting_id: Mapped[int] = mapped_column("SETTING_ID", Number(1), primary_key=True)
    font_size: Mapped[str] = mapped_column("FONT_SIZE_CD", String(8))
    high_contrast: Mapped[bool] = mapped_column("HIGH_CONTRAST_FLG", Flag())
    reduce_motion: Mapped[bool] = mapped_column("REDUCE_MOTION_FLG", Flag())
    updated_at: Mapped[datetime] = mapped_column("UPDATED_AT", TZDateTime())
