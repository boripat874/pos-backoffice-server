"use client"

import React, { useEffect, useState, useCallback , useRef} from 'react'
import Swal from "sweetalert2";
import axios from "axios";
import { config } from "@/app/lib/config";
import LoadingSpinner from "@/app/components/LoadingSpinner"
import { TbPdf } from "react-icons/tb";
// import { useRouter } from "next/navigation";
// import { format, parseISO } from 'date-fns'; // เพิ่ม parseISO ถ้า timestamp เป็น ISO string
import { format, set } from 'date-fns';
import Carddisplay from '@/app/components/Carddisplay';
import { useRouter } from "next/navigation";
import Selectshop  from '@/app/components/selectshop';
import Selectdate from '@/app/components/selectdate';
import jsPDF from 'jspdf';
import { useReactToPrint } from "react-to-print";
// import Image from 'next/image';

// Define interfaces for the report data structures
interface ReportOrder {
  id?: number | string; // Optional ID if available
  ordertimestamp: string;
  shopnameth?: string;
  ordernumber: string;
  ordertotalprice: number;
  vat7pc: number;
  ordertotaldiscount: number;
  orderpricenet: number;
  urlfile: string | null;
  paymenttype: number | string | null; // number = ประเภทการชำระของ POS (1-4), string = ช่องทางชำระของออเดอร์ Online (เช่น "Credit Card"), null = แสดง "-"
  ordertype?: number;           // 0 = Online, 1 = Offline
  orderchannel?: string;        // "Online" | "Offline"
  // ออเดอร์จาก /api/pos/orderinsert (POS_Server 1.0.14)
  terminalid?: string | null;
  transactionid?: string | null;
  // แบ่งชำระ / คืนเงิน (ออเดอร์ Offline)
  issplit?: boolean;
  paymentstatus?: number | null; // 1 = ชำระครบ, 3 = คืนเงินแล้ว
  paymentstatusname?: string | null;
  isrefunded?: boolean;
  refundreason?: string | null;
  refund_at?: string | null;
  payments?: PaymentLine[];
}

// แต่ละส่วนที่ชำระ (บิลช่องทางเดียว = 1 ส่วน, แบ่งชำระ = 2-3 ส่วน)
interface PaymentLine {
  paymenttype: number;
  paymenttypename: string | null;
  amount: number;
  cashreceived: number;
  cashchange: number;
  transactionid: string;
  refno: string | null;
  linestatus: number;
}

interface Shop {
  shopid: string;
  shopnameth: string;
}

interface Product {
  productid: string;
  productnameth: string;
  productprice: number;
  qty: number;
  totalprice: number;
}

interface receipt{
  ordernumber: string;
  receiptnumber: string;
  paymentType : number;
  receiptcash: number;
  receiptchange: number;
  receiptdiscount: number;
  totalprice: number;
  create_at: string;
  orderid: string;
  products: Array<Product>;
}

// interface ReportProduct {
//   id?: number | string; // Optional ID if available
//   ordertimestamp: string;
//   shopnameth: string;
//   productnameth: string;
//   productprice: number | string;
//   qty: number;
//   totalprice: number | string;
// }


// const receiptOrder =  {
//     ordernumber: 'OID25060100001',
//     receiptnumber: 'RID25060100001',
//     paymentType : 'เงินสด',
//     receiptcash: 200,
//     receiptchange: 10,
//     receiptdiscount: 10,
//     totalprice: 190,
//   }
  
  
export default function Reportorder() {
    
  const [receiptOrder, setReceipt] = useState<receipt>();
  const [pdfPreviewUrl, setPdfPreviewUrl] = useState<string | null>(null);
  const [isPdfModalOpen, setIsPdfModalOpen] = useState(false);

  const router = useRouter();
  const [level, setLevel] = useState("");

  const [date, setDate] = useState("-");

  // const [reportproducts, setReportproducts] = useState<ReportProduct[]>([]); // Use interface
  
  // const [searchProduct, setSearchProduct] = useState(""); // เก็บคำค้นหา]
  const [isLoading, setIsLoading] = useState(false);
  
  const [searchOrder, setSearchOrder] = useState(""); // เก็บคำค้นหา
  
  const [reportorders, setReportorders] = useState<ReportOrder[]>([]); // Use interface

  const [totalincome, setTotalincome] = useState(0);
  const [totalcreditcard, setTotalcreditcard] = useState(0);
  const [totalpromptpay, setTotalpromptpay] = useState(0);
  const [totalewallet, setTotalewallet] = useState(0);
  const [totalcash, setTotalcash] = useState(0);
  const [totalorder, setTotalorder] = useState(0);
  const [totalproductsell, setTotalproductsell] = useState(0);

  const [shoplist, setShoplist] = useState<Shop[]>([]);
  const [shopid, setShopid] = useState("");

  const [period, setPeriod] = useState("today");
  const [timestart, setTimeStart] = useState( 
    `${new Date().toISOString().split("T")[0]}`
  );
  const [timeend, setTimeEnd] = useState(
    `${new Date().toISOString().split("T")[0]}`
  );

  const orderPaymentType = [
    { value: 1, label: "Credit Card" },
    { value: 2, label: "PromptPay" },
    { value: 3, label: "E-wallet" },
    { value: 4, label: "เงินสด" },
  ];

  // ประเภทการชำระ
  //   ตัวเลข 1-4 (POS)            -> Credit Card / PromptPay / E-wallet / เงินสด
  //   ข้อความ (ออเดอร์ Online)     -> แสดงตามที่ส่งมา เช่น "Credit Card"
  //   ไม่มี / ไม่รู้จัก           -> "-"
  const paymentLabel = (paymenttype: number | string | null | undefined) => {
    if (paymenttype === null || paymenttype === undefined || paymenttype === "") return "-";
    if (typeof paymenttype === "string" && !/^\d+$/.test(paymenttype.trim())) return paymenttype.trim();
    return orderPaymentType.find((p) => p.value === Number(paymenttype))?.label ?? "-";
  };

  // รายละเอียดการชำระ (tooltip) : ช่องทาง ยอด และเลขธุรกรรม
  const paymentDetail = (order: ReportOrder) => {
    const lines = order.payments || [];
    if (!lines.length) return paymentLabel(order.paymenttype);
    return lines
      .map((p) => `${p.paymenttypename || paymentLabel(p.paymenttype)} ${(Number(p.amount) || 0).toFixed(2)} (${p.transactionid})`)
      .join("\n");
  };

  // สถานะรายการสั่งซื้อ: ordertype 0 = Online, 1 = Offline
  const orderChannel = (order: { ordertype?: number; orderchannel?: string }) =>
    order.orderchannel || (Number(order.ordertype) === 0 ? "Online" : "Offline");

  // ตัวเลือกร้านพิเศษ (เฉพาะ Admin): ทั้งหมด = ทุกร้าน
  // (ยกเลิกตัวเลือก "Online" แล้ว : ออเดอร์จาก /api/pos/orderinsert ผูกกับร้านจริง แสดงในรายงานของร้านนั้น)
  const SHOP_ALL = "all";
  const adminShopOptions = [
    { value: SHOP_ALL, label: "ทั้งหมด" },
  ];

  const searchRef = useRef(searchOrder); // สร้าง ref เก็บค่า search
  const periodRef = useRef(period); // สร้าง ref เก็บค่า period
  const timestartRef = useRef(timestart); // สร้าง ref เก็บค่า shopid
  const timeendRef = useRef(timeend); // สร้าง ref เก็บค่า shopid
  const shopidRef = useRef(shopid); // สร้าง ref เก็บค่า shopid

  // Ref สำหรับ Export PDF
  const componentRef = useRef(null);

  // ฟังก์ชัน Print
  const handlePrint = useReactToPrint({
    contentRef: componentRef,
    documentTitle: "Order list Report",
    onAfterPrint: () => {
      // ลบ URL ชั่วคราวหลังจากพิมพ์เสร็จ
      if (pdfPreviewUrl) {
        URL.revokeObjectURL(pdfPreviewUrl);
        setPdfPreviewUrl(null);
      }
    },
    // เพิ่ม pageStyle เพื่อกำหนด margin ให้มีพื้นที่แสดงเลขหน้าของ Browser
    pageStyle: `
      @page {
        size: A4 landscape; /* หรือ landscape ถ้าต้องการแนวนอนแบบ 1080p จริงๆ */
        margin: 0; 
      }
      @media print {
        /* บังคับให้พื้นหลังและสีมาครบ */
        * {
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
        }
        
        /* บังคับให้ Element ที่ส่งมาพิมพ์ (ซึ่งมักจะกลายเป็น body ในหน้าต่างพิมพ์) ย่อขนาด */
        html, body {
          width: 1920px !important;
          height: 1080px !important;
          zoom: 112% !important; /* ค่าสำหรับ A4 Landscape (1123/1920 ≈ 0.58) */
          margin: 0 !important;
          padding: 0 !important;
        }

       
      }
    `,
  });
  

  useEffect(() => {
  
      const datenow = " " + new Date().toLocaleString('th-TH', {
        hour12: false,
        weekday: 'long',
        month: 'long',
        year: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
      setDate(datenow + " น.");
  
      fetchDataFirst();
  
      const intervalId = setInterval(() => {
            // อัปเดตเวลา
            const datenow = " " + new Date().toLocaleString('th-TH', {
                hour12: false,
                weekday: 'long',
                month: 'long',
                year: 'numeric',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
            });
            setDate(datenow + " น.");
        }, 1000); // ตรวจสอบและอัปเดตทุก 1 วินาที
    
        // fetchData(); // เรียกข้อมูลเมื่อ component โหลดครั้งแรก
  
      return () => {
        clearInterval(intervalId);
      }
    
    }, []);

  // Wrap fetchData in useCallback
  const fetchDataFirst = useCallback(async () => {

    setIsLoading(true);

    try {

      const headers = {
        "Content-Type": "application/json",
        "X-API-KEY": config.apiKey,
        Authorization: `Bearer ${localStorage.getItem("token")}`,
      };

      await axios
        .get(`${config.apiUrl}/backoffice/checklogin`, {
          headers: headers,
        })
        .then((res) => {
          if (res.status == 200) {
            setLevel(res.data.level);
          } else if (res.status == 401) {
            Swal.fire({
              icon: "warning",
              title: "เข้าสู่ระบบ",
              text: "กรุณาเข้าสู่ระบบใหม่อีกครั้ง",
              showCancelButton: true,
              timer: 1500,
            });

            localStorage.removeItem("token");
            router.push("/");
          } else {
            localStorage.removeItem("token");
            router.push("/");
          }
        });


      await axios
        .get(config.apiUrl + "/backoffice/headerdatashopslist", { headers })
        .then(async (shoplist) => {

          setShoplist(shoplist.data.result);

          let shopidref = ""

          if(shoplist.data.result.length > 0){

            setShopid(shoplist.data.result[0].shopid);

            shopidref = shoplist.data.result[0].shopid;

            shopidRef.current = shopidref;


          }
          // .current = shoplist.data.result[0].shopid;

          const paramsOrder = {
            search: searchOrder,
          };

          const params = {
            period: period,
            date_start: timestart,
            date_end: timeend,
          }

          const [

            ordersResponse,
            totalIncomeResponse,
            totalCreditCardResponse,
            totalPromptPayResponse,
            totalEWalletResponse,
            totalCashResponse,
            totalOrderResponse,
            totalProductResponse,
            
          ] = await Promise.all([
            axios.post(`${config.apiUrl}/backoffice/reportorderlist`, 
              { shopid: shopidref},
                {
                  headers,
                  params: paramsOrder,
              }),
            axios.post(`${config.apiUrl}/backoffice/reporttotalincome`, 
              { shopid: shopidref},
                {
                  headers,
                  params
              }),
            axios.post(`${config.apiUrl}/backoffice/reporttotalcreditcard`, 
              { shopid: shopidref},
                {
                  headers,
                  params
              }),
            axios.post(`${config.apiUrl}/backoffice/reporttotalpromptpay`, 
              { shopid: shopidref},
                {
                  headers,
                  params
              }),
            axios.post(`${config.apiUrl}/backoffice/reporttotalewallet`, 
              { shopid: shopidref},
                {
                  headers,
                  params
              }),
            axios.post(`${config.apiUrl}/backoffice/reporttotalcash`, 
              { shopid: shopidref},
                {
                  headers,
                  params
              }),
            axios.post(`${config.apiUrl}/backoffice/reporttotalorder`, 
              { shopid: shopidref},
                {
                  headers,
                  params
              }),
            axios.post(`${config.apiUrl}/backoffice/reportproductsell`, 
              { shopid: shopidref},
                {
                  headers,
                  params
              }),
          ]
        );

          setReportorders(ordersResponse.data.result || []); // Ensure it's an array
          setTotalincome(totalIncomeResponse.data.total_income || 0);
          setTotalcreditcard(totalCreditCardResponse.data.total_creditcard || 0);
          setTotalpromptpay(totalPromptPayResponse.data.total_promptpay || 0);
          setTotalewallet(totalEWalletResponse.data.total_ewallet || 0);
          setTotalcash(totalCashResponse.data.total_cash || 0);
          setTotalorder(totalOrderResponse.data.total_order || 0);
          setTotalproductsell(totalProductResponse.data.total_product || 0);

        });

      

    } catch (err: unknown) {
      console.error("Error fetching report data:", err); // Log error for debugging
      let errorMessage = "เกิดข้อผิดพลาดที่ไม่รู้จัก";
      if (axios.isAxiosError(err)) {
        // Handle Axios-specific errors (e.g., network error, 4xx, 5xx)
        errorMessage = err.response?.data?.message || err.message;
      } else if (err instanceof Error) {
        errorMessage = err.message;
      }
      Swal.fire({
        icon: "error",
        title: "ผิดพลาด",
        text: errorMessage,
      });
    }
    setIsLoading(false);
  }, []);

  const fetchData = useCallback(async () => {

    setIsLoading(true);

    try {

      const headers = {
        "Content-Type": "application/json",
        "X-API-KEY": config.apiKey,
        Authorization: `Bearer ${localStorage.getItem("token")}`,
      };

      const shopidref = shopidRef.current;
      const periodref = periodRef.current;
      const timestartref = timestartRef.current;
      const timeendref = timeendRef.current;
      const searchOrder = searchRef.current

      await axios
        .get(`${config.apiUrl}/backoffice/checklogin`, {
          headers: headers,
        })
        .then((res) => {
          if (res.status == 200) {
            setLevel(res.data.level);
          } else if (res.status == 401) {
            Swal.fire({
              icon: "warning",
              title: "เข้าสู่ระบบ",
              text: "กรุณาเข้าสู่ระบบใหม่อีกครั้ง",
              showCancelButton: true,
              timer: 1500,
            });

            localStorage.removeItem("token");
            router.push("/");
          } else {
            localStorage.removeItem("token");
            router.push("/");
          }
        });

      await axios
        .get(config.apiUrl + "/backoffice/headerdatashopslist", { headers })
        .then(async (shoplist) => {

          setShoplist(shoplist.data.result);

          const paramstotal = {
            period: periodref,
            date_start: timestartref,
            date_end: timeendref,
          };

          const paramsOrder = {
            search: searchOrder,
            period: periodref,
            date_start: timestartref,
            date_end: timeendref,
          };

          const [

            ordersResponse,
            totalIncomeResponse,
            totalCreditCardResponse,
            totalPromptPayResponse,
            totalEWalletResponse,
            totalCashResponse,
            totalOrderResponse,
            totalProductResponse

          ] = await Promise.all([
            axios.post(
              `${config.apiUrl}/backoffice/reportorderlist`,
              { shopid: shopidref },
              {
                headers,
                params: paramsOrder,
              }
            ),
            axios.post(
              `${config.apiUrl}/backoffice/reporttotalincome`,
              { shopid: shopidref },
              {
                headers,
                params: paramstotal,
              }
            ),
            axios.post(
              `${config.apiUrl}/backoffice/reporttotalcreditcard`,
              { shopid: shopidref },
              {
                headers,
                params: paramstotal,
              }
            ),
            axios.post(
              `${config.apiUrl}/backoffice/reporttotalpromptpay`,
              { shopid: shopidref },
              {
                headers,
                params: paramstotal,
              }
            ),
            axios.post(
              `${config.apiUrl}/backoffice/reporttotalewallet`,
              { shopid: shopidref },
              {
                headers,
                params: paramstotal,
              }
            ),
            axios.post(
              `${config.apiUrl}/backoffice/reporttotalcash`,
              { shopid: shopidref },
              {
                headers,
                params: paramstotal,
              }
            ),
            axios.post(
              `${config.apiUrl}/backoffice/reporttotalorder`,
              { shopid: shopidref },
              {
                headers,
                params: paramstotal,
              }
            ),
            axios.post(
              `${config.apiUrl}/backoffice/reportproductsell`,
              { shopid: shopidref },
              {
                headers,
                params: paramstotal,
              }
            ),
          ]);

          setReportorders(ordersResponse.data.result || []); // Ensure it's an array
          setTotalincome(totalIncomeResponse.data.total_income || 0);
          setTotalcreditcard(totalCreditCardResponse.data.total_creditcard || 0);
          setTotalpromptpay(totalPromptPayResponse.data.total_promptpay || 0);
          setTotalewallet(totalEWalletResponse.data.total_ewallet || 0);
          setTotalcash(totalCashResponse.data.total_cash || 0);
          setTotalorder(totalOrderResponse.data.total_order || 0);
          setTotalproductsell(totalProductResponse.data.total_product || 0);
        });
    } catch (err: unknown) {
      console.error("Error fetching report data:", err); // Log error for debugging
      let errorMessage = "เกิดข้อผิดพลาดที่ไม่รู้จัก";
      if (axios.isAxiosError(err)) {
        // Handle Axios-specific errors (e.g., network error, 4xx, 5xx)
        errorMessage = err.response?.data?.message || err.message;
      } else if (err instanceof Error) {
        errorMessage = err.message;
      }
      Swal.fire({
        icon: "error",
        title: "ผิดพลาด",
        text: errorMessage,
      });
    }
    setIsLoading(false);
  }, []);

  const fetchDataOrder = useCallback(async () => {
    setIsLoading(true);
    try {
      const headers = {
        "Content-Type": "application/json",
        "X-API-KEY": config.apiKey,
        Authorization: `Bearer ${localStorage.getItem("token")}`,
      };

      const paramsOrder = {
        search: searchOrder,
        period: periodRef.current,
        timestart: timestartRef.current,
        timeend: timeendRef.current,
      };

      const [ordersResponse] = await Promise.all([
        axios.post(`${config.apiUrl}/backoffice/reportorderlist`, {
          shopid: shopidRef.current,
        },{
          headers,
          params: paramsOrder,
        }),
      ]);

      setReportorders(ordersResponse.data.result || []); // Ensure it's an array
      // setReportproducts(productsResponse.data.result || []); // Ensure it's an array
    } catch (err: unknown) {
      console.error("Error fetching report data:", err); // Log error for debugging
      let errorMessage = "เกิดข้อผิดพลาดที่ไม่รู้จัก";
      if (axios.isAxiosError(err)) {
        // Handle Axios-specific errors (e.g., network error, 4xx, 5xx)
        errorMessage = err.response?.data?.message || err.message;
      } else if (err instanceof Error) {
        errorMessage = err.message;
      }
      Swal.fire({
        icon: "error",
        title: "ผิดพลาด",
        text: errorMessage,
      });
    }
    setIsLoading(false);
  }, [searchOrder]);
  
  // --- CSV Export Helper Functions ---

  const escapeCSV = (value: string | number | null | undefined): string => {
    if (value === null || value === undefined) {
      return '';
    }
    const stringValue = String(value);
    // If the value contains a comma, double quote, or newline, wrap it in double quotes
    // Also, escape any existing double quotes within the value by doubling them
    if (stringValue.includes(',') || stringValue.includes('"') || stringValue.includes('\n')) {
      return `"${stringValue.replace(/"/g, '""')}"`;
    }
    return stringValue;
  };

  const downloadCSV = (csvContent: string, filename: string) => {
    // Add BOM for Excel compatibility with UTF-8 (especially Thai characters)
    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    if (link.download !== undefined) { // Check if HTML5 download attribute is supported
      const url = URL.createObjectURL(blob);
      link.setAttribute("href", url);
      link.setAttribute("download", filename);
      link.style.visibility = 'hidden';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url); // Clean up the object URL
    } else {
        Swal.fire('ข้อผิดพลาด', 'เบราว์เซอร์ของคุณไม่รองรับการดาวน์โหลดไฟล์โดยตรง', 'error');
    }
  };

  const handleExportOrdersCSV = () => {
    if (!reportorders || reportorders.length === 0) {
      Swal.fire('ไม่มีข้อมูล', 'ไม่มีข้อมูลรายการบิลให้ส่งออก', 'info');
      return;
    }

    const headers = ['เวลา วันที่', 'ร้าน', 'หมายเลขบิล', 'สถานะรายการ', 'ราคารวม', 'Vat 7%', 'ส่วนลด', 'ราคารวมสุทธิ', 'การชำระ', 'สถานะการชำระ', 'เลขธุรกรรม', 'Terminal ID'];
    const rows = reportorders.map((order: ReportOrder) => [
      escapeCSV(order.ordertimestamp),
      escapeCSV(order.shopnameth || "-"),
      escapeCSV(order.ordernumber),
      escapeCSV(orderChannel(order)),
      escapeCSV(order.ordertotalprice),
      escapeCSV(order.vat7pc), // Assuming this is 'ราคารวม'
      escapeCSV(Number(order.ordertotaldiscount) || 0),
      escapeCSV(order.orderpricenet),
      escapeCSV(paymentLabel(order.paymenttype)),
      escapeCSV(order.isrefunded ? `คืนเงินแล้ว${order.refundreason ? ` (${order.refundreason})` : ""}` : (order.paymentstatusname || "-")),
      escapeCSV((order.payments || []).map((p) => p.transactionid).join(" | ") || order.transactionid || "-"),
      escapeCSV(order.terminalid || "-")
    ]);

    const csvContent = [
      headers.join(','),
      ...rows.map(row => row.join(','))
    ].join('\n');

    const dateStr = format(new Date(), 'dd-MM-yyyy'); // DD-MM-YYYY
    downloadCSV(csvContent, `order_report_${dateStr}.csv`);
  };

  // --- 2. Function to generate PDF from receiptOrder ---
  const handleGenerateReceiptPdf = async (ordernumber_: string) => {
    
    try {

      setIsLoading(true);

      const headers = {
        "Content-Type": "application/json",
        "X-API-KEY": config.apiKey,
        Authorization: `Bearer ${localStorage.getItem("token")}`,
      };

      // --- Load receiptOrder data from the API ---

      await axios.post(`${config.apiUrl}/backoffice/receiptorder`, {

        ordernumber: ordernumber_,

      },{

        headers,

      }).then(async(res) => {
        setReceipt(res.data);
        const receiptOrder = res.data;

        // คำนวณความสูงอัตโนมัติ
        const baseHeight = 90; // ความสูงพื้นฐาน (header, footer ฯลฯ)
        const lineHeight = 5;  // ความสูงแต่ละบรรทัด
        const productLines = receiptOrder?.products?.length || 0;
        const payLines: PaymentLine[] = receiptOrder?.payments || [];
        // แบ่งชำระ: 1 บรรทัดต่อช่องทาง + เลขธุรกรรม ; คืนเงิน: 3 บรรทัด
        // ออเดอร์จาก orderinsert: Terminal ID / Transaction ID / เลขธุรกรรมการชำระ
        const onlineInfoLines =
          (receiptOrder?.terminalid ? 1 : 0) +
          (receiptOrder?.transactionid ? 1 : 0) +
          (!payLines.length && receiptOrder?.paymenttransactionnumber ? 1 : 0);
        const paymentExtra = (payLines.length > 1 ? payLines.length * 2 : 1) + (receiptOrder?.isrefunded ? 3 : 0) + onlineInfoLines;
        const extraHeight = (productLines + paymentExtra) * lineHeight;
        const totalHeight = baseHeight + extraHeight;

        const doc = new jsPDF({
          unit: "mm",
          format: [80, totalHeight], // 80mm กว้าง, 297mm สูง (หรือปรับความสูงตามต้องการ)
        });

        let fontLoaded = false;

        

        // --- Alternative: Load font file at runtime and convert to Base64 ---
        const fontUrl = '/fonts/thsarabunitalic.ttf'; // Path relative to the public folder
        // const boldFontUrl = '/fonts/THSarabunNew-Bold.ttf'; // Example for bold
  
        const response = await fetch(fontUrl);

        if (!response.ok) {
          throw new Error(`ไม่สามารถโหลดไฟล์ฟอนต์ได้: ${response.statusText}`);
        }

        const fontBlob = await response.blob();
  
        // Convert Blob to Base64
        const base64Font = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => {
            if (typeof reader.result === 'string') {
              resolve(reader.result.split(',')[1]); // Get only the Base64 part
            } else {
              reject(new Error("ไม่สามารถอ่านไฟล์ฟอนต์เป็น Base64 ได้"));
            }
          };
          reader.onerror = reject;
          reader.readAsDataURL(fontBlob);
        });
  
        if (!base64Font) {
          throw new Error("การแปลงฟอนต์เป็น Base64 ล้มเหลว");
        }
  
        // doc.addFileToVFS("/fonts/thsarabunitalic.ttf", base64Font);
        doc.addFont("/fonts/thsarabun.ttf", "Sarabun", "normal");
        doc.addFont("/fonts/thsarabunitalic.ttf", "Sarabun", "italic");
        doc.addFont("/fonts/thsarabunbold.ttf", "Sarabun", "bold");
        doc.addFont("/fonts/thsarabunbolditalic.ttf", "Sarabun", "bolditalic");
  
        doc.setFont("Sarabun", "normal");
        fontLoaded = true;
        
        // --- Content ---
        const pageWidth = doc.internal.pageSize.getWidth();
        const margin = 5;
        let yPosition = 20;

  
        doc.setFontSize(18);
        if (fontLoaded) {
          doc.setFont("Sarabun", "normal"); // Use Sarabun for header if loaded
        } else {
          doc.setFont("helvetica", "normal"); // Fallback
        }

        doc.text("ใบเสร็จรับเงินอย่างย่อ", pageWidth / 2, yPosition, { align: 'center' });
        yPosition += lineHeight * 2;


  
        doc.setFontSize(12);
        if (fontLoaded) {
          doc.setFont("Sarabun", "normal"); // Use Sarabun for body text
        } else {
          doc.setFont("helvetica", "normal"); // Fallback
        }

        if (receiptOrder) {
    
          // Date and Time
          const orderDate = new Date(receiptOrder.create_at*1000);
          const formattedOrderDate = `${orderDate.getDate()}/${orderDate.getMonth() + 1}/${orderDate.getFullYear()}`;
          // เวลา HH:mm (เติม 0 นำหน้าชั่วโมง/นาทีที่เป็นหลักเดียว เช่น 13:06, 03:28)
          const formattedOrderTime = `${String(orderDate.getHours()).padStart(2, "0")}:${String(orderDate.getMinutes()).padStart(2, "0")}`;
    
          doc.text(`วันที่: ${formattedOrderDate}`, margin, yPosition);
          yPosition += lineHeight;
          doc.text(`เวลา: ${formattedOrderTime}`, margin, yPosition);
          yPosition += lineHeight;

          // Order Details
          doc.text(`หมายเลขคำสั่งซื้อ: ${receiptOrder.ordernumber}`, margin, yPosition);
          yPosition += lineHeight;
          doc.text(`หมายเลขใบเสร็จ: ${receiptOrder.receiptnumber || "-"}`, margin, yPosition);
          yPosition += lineHeight;
          doc.text(`สถานะรายการ: ${orderChannel(receiptOrder)}`, margin, yPosition);
          yPosition += lineHeight;
          if (receiptOrder.terminalid) {
            doc.text(`Terminal ID: ${receiptOrder.terminalid}`, margin, yPosition);
            yPosition += lineHeight;
          }
          if (receiptOrder.transactionid) {
            doc.setFontSize(10);
            doc.text(`Transaction ID: ${receiptOrder.transactionid}`, margin, yPosition);
            doc.setFontSize(12);
            yPosition += lineHeight;
          }
          yPosition += 2;
          
          // Financial Details
          const rightAlignX = pageWidth - margin;

          // Product Details
          doc.text("รายการสินค้า", margin, yPosition);
          doc.text(`จำนวน`, rightAlignX-20, yPosition, { align: 'right' });
          doc.text(`ราคารวม`, rightAlignX, yPosition, { align: 'right' });
          yPosition += lineHeight;
    
          receiptOrder.products.forEach((product: any) => {
            // product.productnameth
            const maxLength = 23;
            const productName = product.productnameth.length > maxLength
                ? product.productnameth.slice(0, maxLength) + "..."
                : product.productnameth;

            doc.text(`- ${productName}`, margin, yPosition);
            doc.text(`${product.qty}`, rightAlignX-20, yPosition, { align: 'right' });
            doc.text(`${(product.productprice*product.qty).toFixed(2)}`, rightAlignX, yPosition, { align: 'right' });
            yPosition += lineHeight;

          });
          yPosition += 2;

          // Payment Type
          if (payLines.length > 1) {
            // แบ่งชำระ: แสดงทีละช่องทาง
            doc.text("ประเภทการชำระเงิน: แบ่งชำระ", margin, yPosition);
            yPosition += lineHeight;
            payLines.forEach((p) => {
              doc.text(`- ${p.paymenttypename || paymentLabel(p.paymenttype)}`, margin, yPosition);
              doc.text(`${(Number(p.amount) || 0).toFixed(2)}`, rightAlignX, yPosition, { align: 'right' });
              yPosition += lineHeight;
              doc.setFontSize(10);
              doc.text(`   เลขธุรกรรม: ${p.transactionid}${p.refno ? ` (Ref ${p.refno})` : ""}`, margin, yPosition - 1);
              doc.setFontSize(12);
              yPosition += lineHeight * 0.8;
            });
          } else {
            doc.text(`ประเภทการชำระเงิน: ${paymentLabel(receiptOrder.paymenttype)}`, margin, yPosition);
            yPosition += lineHeight * 1.0;
            if (payLines.length === 1) {
              doc.setFontSize(10);
              doc.text(`เลขธุรกรรม: ${payLines[0].transactionid}${payLines[0].refno ? ` (Ref ${payLines[0].refno})` : ""}`, margin, yPosition - 1);
              doc.setFontSize(12);
              yPosition += lineHeight * 0.8;
            } else if (receiptOrder.paymenttransactionnumber) {
              // ออเดอร์จาก orderinsert: เลขธุรกรรมการชำระ (payment.transactionNumber)
              doc.setFontSize(10);
              doc.text(`เลขธุรกรรม: ${receiptOrder.paymenttransactionnumber}`, margin, yPosition - 1);
              doc.setFontSize(12);
              yPosition += lineHeight * 0.8;
            }
          }
    
    
          // ยอดชำระ / เงินทอน : แบ่งชำระ = เฉพาะส่วนที่เป็นเงินสด
          doc.text(payLines.length > 1 ? "รับเงินสด:" : "ยอดชำระ:", margin, yPosition);
          doc.text(`${(Number(receiptOrder.receiptcash) || 0).toFixed(2)}`, rightAlignX, yPosition, { align: 'right' });
          yPosition += lineHeight;
    
          doc.text("ส่วนลด:", margin, yPosition);
          doc.text(`${(Number(receiptOrder.receiptdiscount) || 0).toFixed(2)}`, rightAlignX, yPosition, { align: 'right' });
          yPosition += lineHeight;
          
          doc.text("เงินทอน:", margin, yPosition);
          doc.text(`${(Number(receiptOrder.receiptchange) || 0).toFixed(2)}`, rightAlignX, yPosition, { align: 'right' });
          yPosition += lineHeight * 1.5;
    
    
          // Total
          doc.setFontSize(14);
          if (fontLoaded) {
            // Example: if you loaded a bold variant
            // doc.setFont("Sarabun", "bold");
            doc.setFont("Sarabun", "normal"); // Or just normal if bold not loaded/needed
          } else {
            doc.setFont("helvetica", "bold");
          }
          doc.text("ยอดรวมสุทธิ:", margin, yPosition);
          doc.text(`${(Number(receiptOrder.totalpricenet) || 0).toFixed(2)} บาท`, rightAlignX, yPosition, { align: 'right' });

          // คืนเงินแล้ว
          if (receiptOrder.isrefunded) {
            yPosition += lineHeight * 1.5;
            doc.setFontSize(12);
            doc.setTextColor(228, 0, 43);
            doc.text("สถานะ: ยกเลิก / คืนเงินแล้ว", margin, yPosition);
            yPosition += lineHeight;
            doc.text(`เวลา: ${receiptOrder.refund_at || "-"}`, margin, yPosition);
            yPosition += lineHeight;
            const reason = String(receiptOrder.refundreason || "-");
            doc.text(`เหตุผล: ${reason.length > 30 ? reason.slice(0, 30) + "..." : reason}`, margin, yPosition);
            doc.setTextColor(0, 0, 0);
          }
    
          // --- Save the PDF ---
          // doc.save(`receipt_${receiptOrder.receiptnumber}.pdf`);
          // doc.output('dataurlnewwindow', { filename: `receipt_${receiptOrder.receiptnumber}.pdf` }); // Use output for preview
          const pdfDataUri = doc.output('datauristring');
          setPdfPreviewUrl(pdfDataUri);
    
          setIsLoading(false);
    
          setIsPdfModalOpen(true);
        }
      });

      
      setIsLoading(false);
    } catch (error) {

      console.error("Error loading or adding font to jsPDF:", error);
      Swal.fire('ข้อผิดพลาด', `${error instanceof Error ? error.message : String(error)}`, 'error');

    }

    
  };

  const closePdfModal = () => {
    setIsPdfModalOpen(false);
    setPdfPreviewUrl(null);
  };
  
  // animation load
  if (isLoading) {
    return <LoadingSpinner />;
  }

  return (
    <div className="flex flex-col">

      {/* Content Area to Print */}
      <div ref={componentRef} className="w-full print:p-4">

        {/* header */}
        <div className="max-w-[1300px] flex flex-row justify-between items-center">
          <div>
            <p className="text-2xl xl:text-4xl pt-4 font-bold text-oxbowteal">
              รายงาน
            </p>
            <p className="text-md xl:text-lg pt-2 text-black">{date}</p>
          </div>
        </div>

        {/* เส้นคั่น */}
        <hr className="mt-2 border-t-3 border-oxbowteal" />

        {/* ตัวเลือกข้อมูล */}
        <div className="w-full h-11 flex flex-row justify-start items-start mt-2 gap-x-4">
          
          {/* เลือกร้านค้า */}
          {level === "Admin" || level === "Owner" ? (
              <>
                {/* <div>
              <select 
                value={shopid} 
                className="w-[180px] h-[40px] rounded-md border-[#009f4d] px-2 border text-black"
                onChange={async(e) => {
                  
                  // setShopid(e.target.value)
                  // shopidRef.current = shopid
                  // fetchData()

                  Promise.all([
                    setShopid(e.target.value),
                    (shopidRef.current = e.target.value),
                    fetchData()
                  ])
                }} 
                >
                {Array.isArray(shoplist) && shoplist.length > 0 ? (
                  shoplist.map((shop: Shop, index: number) => (
                    <option key={index} value={shop.shopid}>{shop.shopnameth}</option>
                  ))
                ) : (
                  <option value="">ไม่มีร้านค้า</option>
                )}
              </select>
            </div> */}

              <Selectshop
                shopid={shopid}
                shopslist={shoplist}
                extraOptions={level === "Admin" ? adminShopOptions : undefined}
                onChange={(value) => {
                  setShopid(value);
                  shopidRef.current = value;
                  fetchData();
                }}
              />
            </>
          ): null}

          {/* Select Date & Export Button Row */}
          <div className="flex flex-col md:flex-row items-start md:items-center gap-4">

            {/* เลือกช่วงเวลา */}
            <Selectdate
              period={period}
              timestart={timestart}
              timeend={timeend}
              periodRef={periodRef}
              onChangePeriod={(value) => {
                setPeriod(value);
                periodRef.current = value;
                fetchData();
              }}
              onChangeTimestart={(value) => {
                const newStartDateString = value;
                setTimeStart(newStartDateString);
                timestartRef.current = newStartDateString;

                // Convert to Date objects for comparison
                const newStartDate = new Date(newStartDateString);
                const currentEndDate = new Date(timeend);
                if (newStartDate > currentEndDate) {
                  setTimeEnd(newStartDateString); // Set timeend to the new timestart
                  timeendRef.current = newStartDateString;
                }

                fetchData();
              }}
              onChangeTimeend={(value) => {
                const newEndDateString = value;
                // Convert to Date objects for comparison
                const newEndDate = new Date(newEndDateString);
                const currentStartDate = new Date(timestart);
                if (newEndDate < currentStartDate) {
                  setTimeEnd(timestart); // Set timeend to the current timestart
                  timeendRef.current = timestart;
                } else {
                  setTimeEnd(newEndDateString);
                  timeendRef.current = newEndDateString;
                }
                fetchData();
              }}
            />

            {/* PDF Export Button */}
            <button 
              className="print:hidden p-2 text-center text-white bg-oxbowteal hover:bg-lessenteal rounded-md h-[40px] px-4 whitespace-nowrap"
              onClick={() => handlePrint()}
            >
              Export to PDF
            </button>

          </div>

          {/* หมายเหตุการ์ดยอดรวม: แสดงทุก user (ออเดอร์ Online ของแต่ละร้านแสดงในตารางแต่ไม่นับรวมยอด) */}
          <p
              className="self-center min-w-0 max-w-[420px] text-[12px] xl:text-[13px] leading-snug text-oxbowteal opacity-80"
              title="ยอดรวมนับเฉพาะออเดอร์หน้าร้าน (Offline) ที่ออกใบเสร็จแล้ว และไม่ถูกยกเลิก"
            >
              <i className="fa-solid fa-circle-info mr-1"></i>
              ยอดสรุปนับเฉพาะออเดอร์หน้าร้านที่ออกใบเสร็จแล้ว ไม่รวมออเดอร์ Online
          </p>


        </div>
  
        {/* การ์ดยอดสรุป */}
        <div className="w-full grid grid-cols-4 xl:grid-cols-7 mt-2 gap-1 xl:gap-1 pr-2">
          
          {/* รายได้รวมทั้งหมดจากทุกช่องทาง */}
          <Carddisplay
            label={"รายได้รวมทั้งหมดจาก\nทุกช่องทาง"}
            value={`฿ ${totalincome.toLocaleString("en-US", {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}`}
            textColor="text-[#FFFFFF]"
            backgroundColor="bg-[#548f85]"
            iconpath={"/icon/money.svg"}
          />

          {/* รายได้รวมทั้งหมดจาก Credit Card */}
          <Carddisplay
            label={"รายได้รวมทั้งหมดจาก\nCredit Card"}
            value={`฿ ${totalcreditcard.toLocaleString("en-US", {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}`}
            textColor="text-[#FFFFFF]"
            backgroundColor="bg-oxbowteal"
            iconpath={"/icon/creait_card.svg"}
          />

          {/* รายได้รวมทั้งหมดจาก PromptPay */}
          <Carddisplay
            label={"รายได้รวมทั้งหมดจาก\nPromptPay"}
            value={`฿ ${totalpromptpay.toLocaleString("en-US", {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}`}
            textColor="text-[#FFFFFF]"
            backgroundColor="bg-deepforest"
            iconpath={"/icon/promaptpay.svg"}
          />

          {/* รายได้รวมทั้งหมดจาก E-wallet */}
          <Carddisplay
            label={"รายได้รวมทั้งหมดจาก\nE-wallet"}
            value={`฿ ${totalewallet.toLocaleString("en-US", {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}`}
            textColor="text-[#FFFFFF]"
            backgroundColor="bg-burntorange"
            iconpath={"/icon/E_wallet.svg"}
          />

          {/* รายได้รวมทั้งหมดจาก เงินสด */}
          <Carddisplay
            label={"รายได้รวมทั้งหมดจาก\nเงินสด"}
            value={`฿ ${totalcash.toLocaleString("en-US", {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}`}
            textColor="text-[#FFFFFF]"
            backgroundColor="bg-earthbrown"
            iconpath={"/icon/cash.svg"}
          />

          {/* บิลที่ขายได้ทั้งหมด */}
          <Carddisplay
            label={"บิลที่ขายได้ทั้งหมด"}
            value={`${totalorder.toLocaleString("en-US")}`}
            textColor="text-[#FFFFFF]"
            backgroundColor="bg-safariyellow"
            iconpath={"/icon/order.svg"}
          />

          {/* สินค้าขายออกทั้งหมดหลายชิ้น */}
          <Carddisplay
            label={"สินค้าขายออกทั้งหมด\nหลายชิ้น"}
            value={`${totalproductsell.toLocaleString("en-US")}`}
            textColor="text-[#FFFFFF]"
            backgroundColor="bg-olivedust"
            iconpath={"/icon/creait_card.svg"}
          />
        </div>

        {/*table */}
        <div className="mt-2 overflow-auto">

          {/* table order */}
          <div className="w-[1325px] xl:w-full mt-0 p-4 rounded-lg bg-oatmilk shadow-sm border">
            {/* Added w-full, max-w, mx-auto */}
            {/* header table */}
            <div className="w-full flex flex-row justify-between items-start text-white gap-4 ">

              {/* Responsive flex direction */}
              <div className="p-2">
                <p className="text-lg xl:text-2xl font-bold text-oxbowteal">
                  {" "}
                  รายงานสั่งซื้อ
                </p>
              </div>

              <div className="p-2 flex flex-row items-start gap-4 sm:gap-6">
                {" "}
                {/* Responsive flex direction and gap */}
                {/* --- Attach onClick handler --- */}
                <button
                  className="btn w-[150px] xl:w-[160px]" // Responsive width
                  onClick={handleExportOrdersCSV}
                  disabled={!reportorders || reportorders.length === 0} // Disable if no data
                >
                  <i className="fa-solid fa-arrow-right-from-bracket mr-2"></i>{" "}
                  <span className="text-[14px] xl:text-[16px]">ส่งออก CSV</span>
                </button>
                <div className="relative">
                  {" "}
                  {/* Responsive width */}
                  <i className="fa-solid fa-magnifying-glass absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-500 z-10"></i>
                  <input
                    type="text"
                    placeholder="Search for Order ..."
                    className="text-[14px] xl:text-[16px] w-[300px] p-2 pl-10 rounded-lg border-0 bg-lessengray text-oxbowteal focus:outline-none focus:ring-2 focus:ring-oxbowteal"
                    onChange={(e) => setSearchOrder(e.target.value)}
                    value={searchOrder}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        fetchDataOrder(); // ค้นหาเมื่อกด Enter
                      }
                    }}
                  />
                </div>
              </div>
            </div>

            {/* Allow horizontal scroll on small screens */}
            <div className="w-full overflow-y-auto">
              {" "}
              {/* Set height and vertical scroll on this div */}
              <table className="w-full text-[16px] table-fixed text-center text-oxbowteal">
                <thead className="sticky top-0 border-b border-t border-oxbowteal bg-oatmilk  shadow-md ">
                  <tr>
                    <th className="h-12 w-[150px] px-2">เวลา วันที่</th>
                    <th className="h-12 w-[140px] px-2">ร้าน</th>
                    <th className="h-12 w-[120px] px-2">หมายเลขบิล</th>
                    <th className="h-12 w-[110px] px-2">สถานะรายการ</th>
                    <th className="h-12 w-[120px] px-2">ราคารวม</th>
                    {/* <th className="h-12 w-[100px] px-2">Vat 7%</th> */}
                    <th className="h-12 w-[100px] px-2">ส่วนลด</th>
                    <th className="h-12 w-[130px] px-2">ราคารวมสุทธิ</th>
                    <th className="h-12 w-[130px] px-2">การชำระ</th>
                    <th className="h-12 w-[100px] px-2">บิล</th>
                  </tr>
                </thead>
                <tbody>
                  {Array.isArray(reportorders) && reportorders.length > 0 ? (
                    reportorders.map((reportorder: ReportOrder, index: number) => (
                      <tr
                        key={index}
                        className="text-oxbowteal border-b border-lessengray hover:bg-hoverteal"
                      >
                        <td className="h-12 px-2 truncate">
                          {(reportorder.ordertimestamp || "").length > 20
                            ? reportorder.ordertimestamp.slice(0, 20) + "..."
                            : reportorder.ordertimestamp}
                        </td>
                        <td className="h-12 px-2 truncate" title={reportorder.shopnameth || ""}>
                          {(reportorder.shopnameth || "-").length > 30
                            ? (reportorder.shopnameth || "").slice(0, 30) + "..."
                            : reportorder.shopnameth || "-"}
                        </td>
                        {/* <td className='h-12 px-2 truncate'>{`ON${Math.floor(Math.random() * 999999999) + 100000000}`}</td> */}
                        <td
                          className="h-12 px-2 truncate"
                          title={[
                            reportorder.ordernumber,
                            reportorder.terminalid ? `Terminal ID: ${reportorder.terminalid}` : "",
                            reportorder.transactionid ? `Transaction ID: ${reportorder.transactionid}` : "",
                          ].filter(Boolean).join("\n")}
                        >
                          {(reportorder.ordernumber || "").length > 30
                            ? reportorder.ordernumber.slice(0, 30) + "..."
                            : reportorder.ordernumber}
                        </td>
                        <td className="h-12 px-2 text-center">
                          <span
                            className={`inline-block min-w-[72px] px-2 py-0.5 rounded-full text-[14px] font-semibold ${
                              orderChannel(reportorder) === "Online"
                                ? "bg-oxbowteal text-white"
                                : "bg-lessengray text-oxbowteal"
                            }`}
                          >
                            {orderChannel(reportorder)}
                          </span>
                        </td>
                        <td className="h-12 px-2 truncate">
                          {Number(reportorder.ordertotalprice).toFixed(2)}
                        </td>
                        {/* <td className="h-12 px-2 text-center">
                          {Number(reportorder.vat7pc).toFixed(2)}
                        </td> */}
                        <td className="h-12 px-2 text-center">
                          {(Number(reportorder.ordertotaldiscount) || 0).toFixed(2)}
                        </td>
                        <td className="h-12 px-2 text-center">
                          {(Number(reportorder.orderpricenet) || 0).toFixed(2)}
                        </td>
                        <td className="h-12 px-2 text-center">
                          {/* แบ่งชำระแสดงเป็น "เงินสด 50 + PromptPay 50" (ยาวเกินจะตัด และแสดงเต็มเมื่อวางเมาส์) */}
                          <div
                            className="max-w-[220px] mx-auto truncate"
                            title={paymentDetail(reportorder)}
                          >
                            {paymentLabel(reportorder.paymenttype)}
                          </div>
                          {reportorder.isrefunded && (
                            <span
                              className="inline-block mt-0.5 px-2 py-0.5 rounded-full text-[12px] font-semibold bg-[#e4002b] text-white"
                              title={`คืนเงินแล้ว${reportorder.refund_at ? ` ${reportorder.refund_at}` : ""}${reportorder.refundreason ? ` : ${reportorder.refundreason}` : ""}`}
                            >
                              คืนเงิน
                            </span>
                          )}
                        </td>
                        <td className="h-12 px-2 text-center items-center justify-center flex">
                          <button
                            onClick={() => handleGenerateReceiptPdf(reportorder.ordernumber)}
                            className="w-4 h-4 xl:w-8 xl:h-8 text-white bg-[#e4002b] hover:bg-red-900 rounded-sm xl:rounded-md flex justify-center items-center"
                          >
                            <TbPdf size={25} />
                          </button>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td
                        colSpan={9}
                        className="py-4 text-[16px] text-center text-oxbowteal opacity-60"
                      >
                        ไม่พบข้อมูลรายการบิล
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
      
      

      {/* PDF Preview Modal */}
      {isPdfModalOpen && pdfPreviewUrl && (
        <div className="w-full h-full bg-black bg-opacity-70 fixed top-0 left-0 inset-0 flex items-center justify-center z-[101]">
          <div
            className="w-[90%] h-[95%] max-w-[500px] max-h-[700px] bg-white rounded-lg shadow-xl flex items-center justify-center"
          >
            <div className='relative w-full h-full'>
              <button
                onClick={closePdfModal}
                className="w-7 h-8 rounded-md btn-sm absolute right-4 top-3 text-white bg-red-500 hover:bg-red-900"

                style={{
                  alignSelf: "flex-end",
                  marginBottom: "10px",
                  zIndex: 1051,
                }}
              >
                <span className='text-lg'>✕</span>
              </button>
              {receiptOrder && (
                <a
                  href={pdfPreviewUrl}
                  download={`receipt_${receiptOrder.receiptnumber}.pdf`}
                  className="absolute right-14 top-3 bg-oxbowteal text-white px-3 py-1 rounded hover:bg-lessenteal"
                >
              
                ดาวน์โหลด PDF
              </a>

              )}
              <iframe
                src={pdfPreviewUrl}
                className='w-full h-full rounded-lg'
                title="PDF Preview"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}