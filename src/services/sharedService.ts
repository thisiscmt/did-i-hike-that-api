import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import { scrypt, randomBytes, timingSafeEqual } from 'crypto';
import { promisify } from 'util';
import { readFile } from 'node:fs/promises';
import session from 'express-session';
import * as winston from 'winston';
import * as connectSequilize from 'connect-session-sequelize';

import { PhotoMetadata } from '../models/models.js';
import { db } from '../db/models/index.js';
import * as Constants from '../constants/constants.js';

const scryptAsync = promisify(scrypt);

const { format, createLogger, transports } = winston;
const { timestamp: timestamp, combine: combine, errors: errors, json: json } = format;

export const getLogger = (): winston.Logger => {
    if (process.env.NODE_ENV === 'development') {
        return createLogger({
            format: combine(timestamp(), errors({ stack: true }), json()),
            defaultMeta: { service: "diht-api" },
            transports: [
                new transports.Console(),
                new transports.File({ filename: Constants.LOG_FILE_NAME })
            ]
        });
    } else {
        return createLogger({
            format: combine(timestamp(), errors({ stack: true }), json()),
            defaultMeta: { service: "diht-api" },
            transports: [
                new transports.File({ filename: Constants.LOG_FILE_NAME })
            ]
        });
    }
};

export const getPMLogData = async (logType: string) => {
    const logFilePath = logType === 'api' ? `${path.join(process.cwd(), Constants.PM2_API_LOG_FILE_NAME)}` : `${path.join(process.cwd(), Constants.PM2_CHECKPOINT_LOG_FILE_NAME)}`;

    return await readFile(logFilePath, { encoding: 'utf8' });
};

export const getSessionStore = () => {
    const sequelizeStore = connectSequilize.default(session.Store);

    return new sequelizeStore({
        db,
        tableName: 'sessions'
    });
};

export const resizePhoto = async (uploadFilePath: string, photoPath: string) => {
    const image = sharp(uploadFilePath);
    const metadata = await image.metadata();
    let moveFile = false;

    if (metadata.width && metadata.width > 1000) {
        const resizedImage = image.withMetadata().resize({
            width: Math.floor(metadata.width * Constants.PHOTO_RESIZE_PERCENTAGE),
            fit: 'contain'
        });

        if (metadata.format === 'jpeg') {
            await resizedImage.jpeg({ quality: 100 }).toFile(photoPath);
        } else {
            await resizedImage.toFile(photoPath);
        }
    } else {
        moveFile = true;
    }

    const thumbnail = image.withMetadata().resize({
        width: Constants.PHOTO_THUMBNAIL_SIZE,
        fit: 'contain'
    });
    const photoExt = path.extname(photoPath)
    const thumbnailPath = photoPath.replace(photoExt, `_thumbnail${photoExt}`);

    if (metadata.format === 'jpeg') {
        await thumbnail.jpeg({ quality: 100 }).toFile(thumbnailPath);
    } else {
        await thumbnail.toFile(thumbnailPath);
    }

    if (moveFile) {
        fs.renameSync(uploadFilePath, photoPath);
    }
};

export const getCaption = (fileName: string, photos: PhotoMetadata[]) => {
    let caption: string | undefined;
    let metadata: PhotoMetadata | undefined;

    if (photos.length > 0) {
        metadata = photos.find((photo: PhotoMetadata) => photo.fileName === fileName);

        if (metadata) {
            caption = metadata.caption || '';
        }
    }

    return caption;
}

export const getDateValue = (value: string) => {
    const newDate = new Date(value);
    const monthPart = (newDate.getMonth() + 1).toString().padStart(2, '0');
    const dayPart = newDate.getDate().toString().padStart(2, '0');

    return `${newDate.getFullYear()}-${monthPart}-${dayPart}`;
};

export const hashPassword = async (password: string) => {
    const salt = randomBytes(16).toString('hex');
    const buf = (await scryptAsync(password, salt, 64)) as Buffer;

    return `${buf.toString('hex')}.${salt}`;
};

export const passwordMatch = async (storedPassword: string, suppliedPassword: string): Promise<boolean> => {
    const [hashedPassword, salt] = storedPassword.split('.');
    const hashedPasswordBuf = Buffer.from(hashedPassword, 'hex');
    const suppliedPasswordBuf = (await scryptAsync(suppliedPassword, salt, 64)) as Buffer;

    return timingSafeEqual(hashedPasswordBuf, suppliedPasswordBuf);
};
