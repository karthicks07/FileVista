/**
 * This file was generated from FileVista.xml
 * WARNING: All changes made to this file will be overwritten
 * @author Mendix Widgets Framework Team
 */
import { DynamicValue, FileValue } from "mendix";
import { CSSProperties } from "react";

export type ThemeEnum = "modern" | "classic";

export type PageNavigationEnum = "scroll" | "buttons";

export type HeightUnitEnum = "pixels" | "percentageOfParent" | "percentageOfView";

export interface FileVistaContainerProps {
    name: string;
    class: string;
    style?: CSSProperties;
    tabIndex?: number;
    file: DynamicValue<FileValue>;
    headert?: DynamicValue<string>;
    theme: ThemeEnum;
    showPrint: boolean;
    showRotate: boolean;
    showDownload: boolean;
    pageNavigation: PageNavigationEnum;
    heightUnit: HeightUnitEnum;
    height: number;
}

export interface FileVistaPreviewProps {
    /**
     * @deprecated Deprecated since version 9.18.0. Please use class property instead.
     */
    className: string;
    class: string;
    style: string;
    styleObject?: CSSProperties;
    readOnly: boolean;
    renderMode: "design" | "xray" | "structure";
    translate: (text: string) => string;
    file: string;
    headert: string;
    theme: ThemeEnum;
    showPrint: boolean;
    showRotate: boolean;
    showDownload: boolean;
    pageNavigation: PageNavigationEnum;
    heightUnit: HeightUnitEnum;
    height: number | null;
}
