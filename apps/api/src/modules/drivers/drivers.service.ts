import { Injectable, NotFoundException } from '@nestjs/common';
import {
  DriverAvailability,
  type CreateDriverDto,
  type UpdateDriverDto,
} from '@ridefleet/shared';
import { PrismaService } from '../../common/prisma/prisma.service';

@Injectable()
export class DriversService {
  constructor(private readonly prisma: PrismaService) {}

  create(data: CreateDriverDto) {
    return this.prisma.driver.create({
      data: {
        name: data.name,
        vehiclePlate: data.vehiclePlate,
        availability: DriverAvailability.AVAILABLE,
      },
    });
  }

  findAll() {
    return this.prisma.driver.findMany({
      orderBy: { createdAt: 'desc' },
    });
  }

  async findById(id: string) {
    const driver = await this.prisma.driver.findUnique({ where: { id } });
    if (!driver) {
      throw new NotFoundException(`Driver ${id} not found`);
    }

    return driver;
  }

  async update(id: string, data: UpdateDriverDto) {
    await this.findById(id);

    return this.prisma.driver.update({
      where: { id },
      data,
    });
  }

  async remove(id: string) {
    await this.findById(id);
    await this.prisma.driver.delete({ where: { id } });
    return { id };
  }

  updateAvailability(id: string, availability: DriverAvailability) {
    return this.update(id, { availability });
  }

  findAvailableDriver() {
    return this.prisma.driver.findFirst({
      where: { availability: DriverAvailability.AVAILABLE },
      orderBy: { createdAt: 'asc' },
    });
  }

  countAvailableDrivers() {
    return this.prisma.driver.count({
      where: { availability: DriverAvailability.AVAILABLE },
    });
  }

  markBusy(id: string) {
    return this.updateAvailability(id, DriverAvailability.BUSY);
  }

  markAvailable(id: string) {
    return this.updateAvailability(id, DriverAvailability.AVAILABLE);
  }
}
