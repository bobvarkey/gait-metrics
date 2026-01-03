import jsPDF from 'jspdf';
import 'jspdf-autotable';
import { GaitReport, Patient, GaitMetric } from '@/types/gait';

declare module 'jspdf' {
  interface jsPDF {
    autoTable: (options: any) => jsPDF;
  }
}

interface ReportData {
  patient: Patient;
  report: GaitReport;
  metrics: GaitMetric[];
}

export function generateGaitReportPDF(data: ReportData): void {
  const { patient, report, metrics } = data;
  const doc = new jsPDF();

  const primaryColor: [number, number, number] = [14, 116, 144]; // Teal
  const textColor: [number, number, number] = [30, 41, 59];
  const mutedColor: [number, number, number] = [100, 116, 139];

  // Header
  doc.setFillColor(...primaryColor);
  doc.rect(0, 0, 210, 35, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(24);
  doc.setFont('helvetica', 'bold');
  doc.text('GaitMetrics', 15, 18);

  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text('Clinical Gait Analysis Report', 15, 26);

  const reportDate = new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(report.timestamp);
  doc.text(reportDate, 195, 18, { align: 'right' });

  // Patient Info Section
  doc.setTextColor(...textColor);
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text('Patient Information', 15, 50);

  doc.setDrawColor(...primaryColor);
  doc.setLineWidth(0.5);
  doc.line(15, 53, 195, 53);

  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...mutedColor);

  const patientInfo = [
    ['Name:', patient.name],
    ['Age:', `${patient.age} years`],
    ['Height:', `${patient.height} cm`],
    ['Weight:', patient.weight ? `${patient.weight} kg` : 'N/A'],
  ];

  let yPos = 62;
  patientInfo.forEach(([label, value]) => {
    doc.setTextColor(...mutedColor);
    doc.text(label, 15, yPos);
    doc.setTextColor(...textColor);
    doc.setFont('helvetica', 'bold');
    doc.text(value, 45, yPos);
    doc.setFont('helvetica', 'normal');
    yPos += 7;
  });

  // Overall Score
  const overallScore = Math.round(
    report.steadinessScore * 40 +
      Math.min(report.speed / 1.2, 1) * 30 +
      (1 - report.asymmetry / 20) * 30
  );

  doc.setFillColor(240, 249, 255);
  doc.roundedRect(120, 56, 75, 35, 3, 3, 'F');

  doc.setTextColor(...primaryColor);
  doc.setFontSize(28);
  doc.setFont('helvetica', 'bold');
  doc.text(overallScore.toString(), 157.5, 75, { align: 'center' });

  doc.setFontSize(10);
  doc.setTextColor(...mutedColor);
  doc.setFont('helvetica', 'normal');
  doc.text('Overall Gait Score', 157.5, 85, { align: 'center' });

  // Metrics Table
  doc.setTextColor(...textColor);
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text('Gait Metrics Summary', 15, 105);
  doc.line(15, 108, 195, 108);

  const metricsTableData = metrics.map((m) => {
    let displayValue = m.value.toString();
    if (m.unit === 'm/s' || m.unit === 'm') {
      displayValue = m.value.toFixed(2);
    } else if (m.unit === '' && m.value <= 1) {
      displayValue = (m.value * 100).toFixed(0) + '%';
    } else {
      displayValue = m.value.toFixed(1);
    }

    return [
      m.name,
      `${displayValue} ${m.unit}`,
      `${m.normalRange.min}–${m.normalRange.max} ${m.unit}`,
      m.status.charAt(0).toUpperCase() + m.status.slice(1),
    ];
  });

  doc.autoTable({
    startY: 115,
    head: [['Metric', 'Value', 'Normal Range', 'Status']],
    body: metricsTableData,
    theme: 'striped',
    headStyles: {
      fillColor: primaryColor,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    styles: {
      fontSize: 10,
      cellPadding: 4,
    },
    columnStyles: {
      0: { fontStyle: 'bold' },
      3: { halign: 'center' },
    },
    didParseCell: (data: any) => {
      if (data.section === 'body' && data.column.index === 3) {
        const status = data.cell.raw.toLowerCase();
        if (status === 'normal') {
          data.cell.styles.textColor = [34, 197, 94];
        } else if (status === 'warning') {
          data.cell.styles.textColor = [245, 158, 11];
        } else if (status === 'critical') {
          data.cell.styles.textColor = [239, 68, 68];
        }
      }
    },
  });

  // 6MWT Section
  const finalY = (doc as any).lastAutoTable.finalY + 15;

  doc.setTextColor(...textColor);
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text('6-Minute Walk Test', 15, finalY);
  doc.line(15, finalY + 3, 195, finalY + 3);

  if (report.sixMinuteWalkDistance) {
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');

    const sixMWTData = [
      ['Distance Walked:', `${report.sixMinuteWalkDistance} meters`],
      ['Average Speed:', `${(report.sixMinuteWalkDistance / 360).toFixed(2)} m/s`],
      ['Estimated Steps:', `${Math.round(report.sixMinuteWalkDistance / 0.6)}`],
    ];

    let sixMWTY = finalY + 12;
    sixMWTData.forEach(([label, value]) => {
      doc.setTextColor(...mutedColor);
      doc.text(label, 15, sixMWTY);
      doc.setTextColor(...textColor);
      doc.setFont('helvetica', 'bold');
      doc.text(value, 55, sixMWTY);
      doc.setFont('helvetica', 'normal');
      sixMWTY += 7;
    });
  } else {
    doc.setFontSize(10);
    doc.setTextColor(...mutedColor);
    doc.text('No 6-Minute Walk Test data available.', 15, finalY + 12);
  }

  // Clinical Notes Section
  const notesY = report.sixMinuteWalkDistance ? finalY + 40 : finalY + 25;

  doc.setTextColor(...textColor);
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text('Clinical Insights', 15, notesY);
  doc.line(15, notesY + 3, 195, notesY + 3);

  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...textColor);

  const insights: string[] = [];

  if (report.asymmetry > 5) {
    insights.push(
      `• Asymmetry of ${report.asymmetry.toFixed(1)}% detected – consider physical therapy evaluation.`
    );
  } else {
    insights.push('• Gait symmetry within normal limits.');
  }

  if (report.speed >= 0.8) {
    insights.push(
      `• Walking speed of ${report.speed.toFixed(2)} m/s indicates good mobility.`
    );
  } else {
    insights.push(
      `• Walking speed below 0.8 m/s may indicate mobility concerns.`
    );
  }

  if (report.steadinessScore >= 0.7) {
    insights.push('• Stability measures are within expected range.');
  } else {
    insights.push('• Reduced stability detected – fall risk assessment recommended.');
  }

  let insightsY = notesY + 12;
  insights.forEach((insight) => {
    doc.text(insight, 15, insightsY);
    insightsY += 7;
  });

  // Footer
  doc.setFillColor(248, 250, 252);
  doc.rect(0, 275, 210, 22, 'F');

  doc.setFontSize(8);
  doc.setTextColor(...mutedColor);
  doc.text(
    'This report is for informational purposes only and does not constitute a medical diagnosis.',
    105,
    283,
    { align: 'center' }
  );
  doc.text(
    `Generated by GaitMetrics Clinical Gait Analysis | ${new Date().toLocaleString()}`,
    105,
    290,
    { align: 'center' }
  );

  // Save PDF
  const fileName = `GaitReport_${patient.name.replace(/\s+/g, '_')}_${
    new Date().toISOString().split('T')[0]
  }.pdf`;
  doc.save(fileName);
}
